/**
 * [INPUT]: Reads session state from useAuth and chat results from pollChat.
 * [OUTPUT]: Exports the Chatbot component with text and voice controls.
 * [POS]: Owns the floating chat panel, its conversation and request lifecycle.
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
"use client";
import { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, Mic, MicOff, Volume2, VolumeX, Siren, LogIn, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { apiFetch, ApiError } from '@/lib/api';
import { pollChat, ChatJobFailedError, ChatJobPendingError } from '@/lib/chat';
import { useAuth } from '@/components/Providers';

// Pinned AI-chat contract (CLI_ORCHESTRATION.md): 8 KB message cap (matches
// the backend), `share_chart` is the opt-in flag — default OFF.
const MAX_MESSAGE_LENGTH = 8000; // ~8 KB of UTF-8 text

// Emergency intent is surfaced BEFORE any model call (ADR: 112/108 copy,
// non-diagnostic). A local keyword match mirrors the server-side branch so
// the UI can render the emergency card immediately for the user's message.
const EMERGENCY_RE = /\b(911|112|108|emergency|suicid\w*|self[- ]?harm|hurt myself|overdose|call (the )?(ambulance|doctor)s now)\b/i;

interface SpeechRecognitionConstructor {
    new(): SpeechRecognition;
}

declare global {
    interface Window {
        SpeechRecognition: SpeechRecognitionConstructor;
        webkitSpeechRecognition: SpeechRecognitionConstructor;
    }
}

interface SpeechRecognitionEvent extends Event {
    results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
    error: string;
}

interface SpeechRecognition extends EventTarget {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onresult: (event: SpeechRecognitionEvent) => void;
    onerror: (event: SpeechRecognitionErrorEvent) => void;
    onend: () => void;
    start: () => void;
    stop: () => void;
}

type Message = {
    id: string;
    sender: 'user' | 'bot';
    text: string;
    timestamp: Date;
    // Emergency flag: render the emergency card instead of the normal bubble.
    emergency?: boolean;
    // A failed queued chat (job status failed, or the poll budget ran out)
    // renders a retry affordance that re-sends the user's message.
    retryText?: string;
};

const Chatbot: React.FC = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [messages, setMessages] = useState<Message[]>([
        {
            id: '1',
            sender: 'bot',
            text: 'Hello! I am your HealthTrack+ assistant. How can I help you today?',
            timestamp: new Date(),
        },
    ]);
    const nextMessageId = useRef(2);
    const allocateMessageId = () => String(nextMessageId.current++);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isListening, setIsListening] = useState(false);
    const [voiceEnabled, setVoiceEnabled] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);
    // Opt-in flag per the AI-chat contract: when ON the assistant may use the
    // user's chart data; default OFF so the model gets a general assistant.
    const [shareChart, setShareChart] = useState(false);
    const { isAuthenticated } = useAuth();
    const audioRef = useRef<HTMLAudioElement>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const recognitionRef = useRef<SpeechRecognition | null>(null);
    // Cancels the in-flight chat request + job poll when the panel unmounts,
    // so a closed panel never keeps polling the worker.
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => () => abortRef.current?.abort(), []);

    // Initialize Speech Recognition
    useEffect(() => {
        const SpeechRecognitionClass = (window as Window).SpeechRecognition || (window as Window).webkitSpeechRecognition;
        if (SpeechRecognitionClass) {
            recognitionRef.current = new SpeechRecognitionClass();
            if (recognitionRef.current) {
                recognitionRef.current.continuous = false;
                recognitionRef.current.interimResults = false;
                recognitionRef.current.lang = 'en-US';

                recognitionRef.current.onresult = (event: SpeechRecognitionEvent) => {
                    const transcript = event.results[0][0].transcript;
                    setInput(transcript);
                    setIsListening(false);
                };

                recognitionRef.current.onerror = (event: SpeechRecognitionErrorEvent) => {
                    console.error('Speech recognition error:', event.error);
                    setIsListening(false);
                };

                recognitionRef.current.onend = () => {
                    setIsListening(false);
                };
            }
        }

        // Preload voices
        const loadVoices = () => {
            window.speechSynthesis.getVoices();
        };
        loadVoices();
        if (window.speechSynthesis.onvoiceschanged !== undefined) {
            window.speechSynthesis.onvoiceschanged = loadVoices;
        }
    }, []);

    // Text to Speech Function with Premium Female Voice
    const speak = (text: string) => {
        if (!voiceEnabled) return;

        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);

        // Get all available voices
        const voices = window.speechSynthesis.getVoices();

        // Priority list of premium female voices (ordered by quality)
        const premiumVoiceNames = [
            'Google UK English Female',           // High quality Google voice
            'Microsoft Aria Online (Natural)',    // Natural sounding Windows 11 voice
            'Microsoft Jenny Online (Natural)',   // Another premium Windows voice  
            'Samantha',                           // MacOS premium voice
            'Karen',                              // Australian accent
            'Victoria',                           // UK accent
            'Microsoft Zira Desktop',             // Standard Windows female voice
            'Microsoft Zira',                     // Fallback Zira
            'Google US English Female',           // US Google voice
            'Fiona',                              // Scottish accent
            'Moira',                              // Irish accent
            'Tessa',                              // South African accent
            'Veena',                              // Indian accent
        ];

        // Find the best available voice from our priority list
        let selectedVoice = null;
        for (const voiceName of premiumVoiceNames) {
            const found = voices.find(v =>
                v.name.toLowerCase().includes(voiceName.toLowerCase()) ||
                v.name === voiceName
            );
            if (found) {
                selectedVoice = found;
                break;
            }
        }

        // Fallback: look for any voice with female-related keywords
        if (!selectedVoice) {
            selectedVoice = voices.find(voice =>
                voice.name.toLowerCase().includes('female') ||
                voice.name.toLowerCase().includes('woman') ||
                voice.name.toLowerCase().includes('girl')
            );
        }

        // Final fallback: any English voice that sounds feminine
        if (!selectedVoice) {
            selectedVoice = voices.find(voice =>
                voice.lang.startsWith('en') &&
                (voice.name.toLowerCase().includes('natural') ||
                    voice.name.toLowerCase().includes('premium'))
            );
        }

        if (selectedVoice) {
            utterance.voice = selectedVoice;
            console.log('Using voice:', selectedVoice.name);
        }

        // Optimized settings for attractive, warm female voice
        utterance.pitch = 1.12;      // Slightly higher pitch for feminine tone
        utterance.rate = 1.1;        // Faster, natural conversational speed
        utterance.volume = 0.95;     // Clear but not harsh

        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utterance);
    };

    const toggleListening = () => {
        if (isListening) {
            recognitionRef.current?.stop();
        } else {
            setIsListening(true);
            recognitionRef.current?.start();
        }
    };

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages, isOpen]);

    // The heavy chat path: one POST /chatbot/api that either answers
    // synchronously (legacy 200 {response}) or enqueues a 202 {job_id} that we
    // poll to completion. Shared by the send button and the retry affordance.
    const runChat = async (text: string, shareChartFlag: boolean) => {
        setIsLoading(true);
        setChatError(null);
        const controller = new AbortController();
        abortRef.current = controller;

        // Emergency intent is surfaced immediately (non-diagnostic). The server
        // runs the same branch BEFORE any model call; this local check just
        // shows the card without waiting on the model round-trip.
        const emergencyDetected = EMERGENCY_RE.test(text);

        try {
            const result = await pollChat(text, shareChartFlag, { signal: controller.signal });
            // The server may also flag an emergency even when the local
            // keyword check missed it; honor whichever fired.
            const emergency = emergencyDetected || Boolean(result.emergency);
            const botMessage: Message = {
                id: allocateMessageId(),
                sender: 'bot',
                text: result.response,
                timestamp: new Date(),
                emergency,
            };
            setMessages((prev) => [...prev, botMessage]);

            // Play the TTS audio when enabled. The endpoint may 503 when the
            // backend's TTS key is missing - surface it visibly and fall back
            // to the local Web Speech synthesis.
            let playedTts = false;
            if (voiceEnabled) {
                let ttsFailed = false;
                try {
                    const ttsData = await apiFetch<{ audio?: string }>("/chatbot/api/tts", {
                        method: 'POST',
                        body: { text: botMessage.text },
                    });
                    if (ttsData.audio) {
                        const audio = audioRef.current;
                        if (!audio) throw new Error('no audio element');
                        audio.src = ttsData.audio;
                        audio.onended = () => setIsSpeaking(false);
                        audio.onerror = () => setIsSpeaking(false);
                        setIsSpeaking(true);
                        await audio.play();
                        playedTts = true;
                    }
                } catch {
                    ttsFailed = true;
                }
                if (ttsFailed) {
                    setChatError('Voice playback unavailable (TTS not configured).');
                }
            }
            if (!playedTts) {
                speak(botMessage.text);
            }
        } catch (err) {
            // A user-initiated cancel (panel closed) is not an error.
            if (err instanceof DOMException && err.name === 'AbortError') return;
            if (err instanceof ApiError && err.status === 401) return; // apiFetch already redirected to /login
            if (err instanceof ChatJobFailedError || err instanceof ChatJobPendingError) {
                // The queued answer failed (or is still running past the
                // poll budget): surface a retry bubble that re-sends the
                // user's original message.
                const retryMessage: Message = {
                    id: allocateMessageId(),
                    sender: 'bot',
                    text:
                        err instanceof ChatJobPendingError
                            ? err.message
                            : "The assistant could not finish that answer.",
                    timestamp: new Date(),
                    retryText: text,
                };
                setMessages((prev) => [...prev, retryMessage]);
                return;
            }
            const errorMessage: Message = {
                id: allocateMessageId(),
                sender: 'bot',
                text: "I'm having trouble connecting. Please try again.",
                timestamp: new Date(),
            };
            setMessages((prev) => [...prev, errorMessage]);
            setChatError(err instanceof Error ? err.message : 'Unable to reach the assistant.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSend = async () => {
        if (!input.trim()) return;
        // Enforce the same 8 KB cap as the backend so a rejected message never
        // reaches the wire; the UI also blocks the send button above the cap.
        const text = input.slice(0, MAX_MESSAGE_LENGTH).trim();
        if (text.length >= MAX_MESSAGE_LENGTH) {
            setChatError(`Messages are capped at ${MAX_MESSAGE_LENGTH} characters. Please shorten your message.`);
            return;
        }

        const userMessage: Message = {
            id: allocateMessageId(),
            sender: 'user',
            text,
            timestamp: new Date(),
        };
        setMessages((prev) => [...prev, userMessage]);
        setInput('');
        void runChat(text, shareChart);
    };

    // Retry affordance for a failed/pending queued answer: re-send the same
    // user text without duplicating the user bubble.
    const handleRetry = (originalText: string) => {
        if (!originalText) return;
        void runChat(originalText, shareChart);
    };

    const handleKeyPress = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    return (
        <div className="fixed bottom-6 right-6 z-[100] flex flex-col items-end pointer-events-none font-sans">
            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ opacity: 0, y: 20, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 20, scale: 0.95 }}
                        transition={{ duration: 0.25, ease: 'easeOut' }}
                        className="pointer-events-auto mb-4 w-[360px] sm:w-[400px] h-[600px] flex flex-col shadow-2xl rounded-3xl bg-white overflow-hidden border border-slate-100 ring-1 ring-slate-900/5"
                    >
                        {/* Premium Header */}
                        <div className="bg-slate-900 px-6 py-5 flex items-center justify-between shrink-0 relative overflow-hidden">
                            {/* Decorative background elements */}
                            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/20 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none"></div>
                            <div className="absolute bottom-0 left-0 w-24 h-24 bg-teal-500/20 rounded-full blur-2xl -ml-12 -mb-12 pointer-events-none"></div>

                            <div className="flex items-center gap-4 relative z-10">
                                <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-blue-500 to-teal-400 flex items-center justify-center shadow-lg shadow-blue-500/20">
                                    <Sparkles className="h-6 w-6 text-white" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-white text-lg tracking-tight">HealthTrack+</h3>
                                    <div className="flex items-center gap-2">
                                        <span className={cn(
                                            "w-2 h-2 rounded-full",
                                            isSpeaking ? "bg-yellow-400 animate-pulse shadow-[0_0_8px_rgba(250,204,21,0.6)]" : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.4)]"
                                        )} />
                                        <span className="text-xs text-slate-300 font-medium">
                                            {isSpeaking ? "Speaking..." : "AI Assistant Online"}
                                        </span>
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-1 relative z-10">
                                <button
                                    onClick={() => {
                                        setVoiceEnabled(!voiceEnabled);
                                        if (voiceEnabled) window.speechSynthesis.cancel();
                                    }}
                                    className={cn(
                                        "p-2 rounded-full transition-all duration-200",
                                        voiceEnabled
                                            ? "bg-white/10 text-white hover:bg-white/20"
                                            : "text-slate-400 hover:text-white hover:bg-white/10"
                                    )}
                                    title={voiceEnabled ? "Mute Voice" : "Enable Voice"}
                                >
                                    {voiceEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
                                </button>
                                <button
                                    onClick={() => setIsOpen(false)}
                                    className="p-2 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-all duration-200"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                        </div>

                        {/* TTS audio element */}
                        <audio ref={audioRef} className="hidden" />

                        {/* Error banner (e.g. 503 - backend API key missing, or network failure) */}
                        {chatError && (
                            <div className="px-4 py-2.5 bg-red-50 border-b border-red-100 text-xs font-medium text-red-700 flex items-center justify-between shrink-0">
                                <span>{chatError}</span>
                                <button
                                    onClick={() => setChatError(null)}
                                    className="ml-2 text-red-400 hover:text-red-600 font-bold"
                                    aria-label="Dismiss error"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        )}

                        {/* Auth-gated body: the AI chat is a session feature */}
                        {!isAuthenticated ? (
                            <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center bg-slate-50/50">
                                <div className="h-14 w-14 rounded-2xl bg-slate-100 flex items-center justify-center">
                                    <LogIn className="h-7 w-7 text-slate-400" />
                                </div>
                                <div>
                                    <p className="text-sm font-bold text-slate-700">Sign in to chat with the assistant</p>
                                    <p className="text-xs text-slate-400 mt-1">The AI assistant is available to your secure account.</p>
                                </div>
                                <a
                                    href="/login"
                                    className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-5 py-2.5 text-xs font-black uppercase tracking-widest text-white hover:bg-blue-700"
                                >
                                    Go to sign in
                                </a>
                            </div>
                        ) : (
                        <div className="flex-1 overflow-y-auto p-5 space-y-6 bg-slate-50/50 scroll-smooth">
                            {messages.map((msg) => (
                                <motion.div
                                    key={msg.id}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.3 }}
                                    className={cn("flex w-full", msg.sender === 'user' ? "justify-end" : "justify-start")}
                                >
                                    {msg.emergency ? (
                                        // Emergency card: non-diagnostic 112/108 copy.
                                        // Shown for any message flagged as an emergency
                                        // (local keyword match or server flag).
                                        <div className="w-full max-w-[95%] rounded-2xl border-2 border-red-300 bg-red-50 p-4 shadow-sm">
                                            <div className="flex items-center gap-3">
                                                <div className="h-10 w-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                                                    <Siren className="h-5 w-5 text-red-600" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-black text-red-700">If this is a medical emergency, call for help now.</p>
                                                    <p className="text-xs text-red-600 mt-0.5">Emergency numbers: 112 (EU/IN landline) or 108. You can also call your local emergency line.</p>
                                                </div>
                                            </div>
                                            {msg.text && (
                                                <p className="mt-3 text-sm text-slate-700 whitespace-pre-wrap">{msg.text}</p>
                                            )}
                                            <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-red-400">
                                                This assistant cannot diagnose. In an emergency, always call your local emergency number first.
                                            </p>
                                        </div>
                                    ) : (
                                    <div className={cn(
                                        "flex flex-col gap-1 max-w-[85%]",
                                        msg.sender === 'user' ? "items-end" : "items-start"
                                    )}>
                                        <div className={cn(
                                            "px-5 py-3.5 text-[15px] leading-relaxed shadow-sm",
                                            msg.sender === 'user'
                                                ? "bg-blue-600 text-white rounded-2xl rounded-tr-sm"
                                                : msg.retryText
                                                    ? "bg-amber-50 text-slate-700 border border-amber-200 rounded-2xl rounded-tl-sm"
                                                    : "bg-white text-slate-700 border border-slate-100 rounded-2xl rounded-tl-sm"
                                        )}>
                                            <p className="whitespace-pre-wrap">{msg.text}</p>
                                            {msg.retryText && !isLoading && (
                                                <button
                                                    onClick={() => handleRetry(msg.retryText!)}
                                                    className="mt-2 text-xs font-bold text-amber-700 underline underline-offset-2 hover:text-amber-800"
                                                >
                                                    Try again
                                                </button>
                                            )}
                                        </div>
                                        <span className="text-[10px] font-medium text-slate-400 px-1">
                                            {msg.sender === 'bot' ? 'HealthTrack+ AI • ' : 'You • '}
                                            {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                    )}
                                </motion.div>
                            ))}

                            {isLoading && (
                                <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    className="flex justify-start w-full"
                                >
                                    <div className="bg-white px-5 py-4 rounded-2xl rounded-tl-sm border border-slate-100 shadow-sm flex items-center gap-3">
                                        <div className="flex gap-1.5">
                                            {[0, 1, 2].map((i) => (
                                                <motion.div
                                                    key={i}
                                                    animate={{
                                                        y: [0, -6, 0],
                                                        opacity: [0.6, 1, 0.6]
                                                    }}
                                                    transition={{ repeat: Infinity, duration: 0.6, delay: i * 0.15 }}
                                                    className="w-2.5 h-2.5 bg-blue-500 rounded-full"
                                                />
                                            ))}
                                        </div>
                                        <span className="text-xs font-medium text-slate-400">Thinking...</span>
                                    </div>
                                </motion.div>
                            )}
                            <div ref={messagesEndRef} />
                        </div>
                        )}

                        {/* Non-clinical disclaimer + share-chart opt-in toggle */}
                        {isAuthenticated && (
                        <div className="px-5 py-2.5 bg-white border-t border-slate-100 shrink-0 space-y-2">
                            <label className="flex items-center gap-2.5 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={shareChart}
                                    onChange={(e) => setShareChart(e.target.checked)}
                                    className="h-4 w-4 rounded accent-blue-600"
                                />
                                <span className="text-[11px] font-bold text-slate-600">
                                    Share my chart data with the assistant
                                </span>
                            </label>
                            <div className="flex items-center gap-2 text-[10px] text-slate-400">
                                <Info className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                    General information only — not medical advice, diagnosis or treatment.
                                </span>
                            </div>
                        </div>
                        )}

                        {/* Input Area — hidden for anonymous visitors */}
                        {!isAuthenticated ? null : (
                        <div className="p-5 bg-white border-t border-slate-100">
                            <div className="relative flex items-center gap-2">
                                <motion.button
                                    whileTap={{ scale: 0.95 }}
                                    onClick={toggleListening}
                                    className={cn(
                                        "p-3 rounded-xl transition-all duration-300 shadow-sm border",
                                        isListening
                                            ? "bg-red-50 border-red-200 text-red-500"
                                            : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                                    )}
                                >
                                    {isListening ? (
                                        <span className="relative flex h-5 w-5">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                            <MicOff className="relative inline-flex h-5 w-5" />
                                        </span>
                                    ) : (
                                        <Mic className="h-5 w-5" />
                                    )}
                                </motion.button>

                                <div className="flex-1 relative">
                                    <input
                                        type="text"
                                        value={input}
                                        maxLength={MAX_MESSAGE_LENGTH}
                                        onChange={(e) => setInput(e.target.value)}
                                        onKeyDown={handleKeyPress}
                                        placeholder={isListening ? "Listening..." : "Tell me what's on your mind..."}
                                        aria-label="Assistant message"
                                        className="w-full pl-5 pr-4 py-3.5 bg-slate-50 border-slate-200 rounded-xl text-[15px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition-all shadow-sm"
                                    />
                                    {input.length > MAX_MESSAGE_LENGTH * 0.9 && (
                                        <span className={cn(
                                            "absolute -top-4 right-1 text-[10px] font-bold",
                                            input.length >= MAX_MESSAGE_LENGTH ? "text-red-500" : "text-amber-500"
                                        )}>
                                            {input.length}/{MAX_MESSAGE_LENGTH}
                                        </span>
                                    )}
                                </div>

                                <motion.button
                                    whileHover={{ scale: 1.05 }}
                                    whileTap={{ scale: 0.95 }}
                                    disabled={!input.trim() || isLoading || input.length >= MAX_MESSAGE_LENGTH}
                                    onClick={handleSend}
                                    aria-label="Send message"
                                    className={cn(
                                        "p-3.5 rounded-xl shadow-md transition-all duration-300 flex items-center justify-center",
                                        input.trim() && input.length < MAX_MESSAGE_LENGTH
                                            ? "bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/30"
                                            : "bg-slate-100 text-slate-300 shadow-none cursor-not-allowed"
                                    )}
                                >
                                    <Send className="h-5 w-5" />
                                </motion.button>
                            </div>
                            <div className="mt-3 flex items-center justify-center gap-2 text-[10px] text-slate-400">
                                <div className="h-px w-8 bg-slate-200"></div>
                                <span>HealthTrack+ AI can make mistakes. Verify important info.</span>
                                <div className="h-px w-8 bg-slate-200"></div>
                            </div>
                        </div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Floating Button */}
            <motion.button
                whileHover={{ scale: 1.05, rotate: isOpen ? 90 : 0 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => setIsOpen(!isOpen)}
                aria-label={isOpen ? "Close assistant" : "Open assistant"}
                className={cn(
                    "pointer-events-auto h-16 w-16 rounded-2xl shadow-2xl transition-all duration-300 flex items-center justify-center ring-4 ring-white/20 backdrop-blur-sm",
                    isOpen
                        ? "bg-slate-800 rotate-90"
                        : "bg-gradient-to-tr from-blue-600 to-teal-500 hover:shadow-blue-500/40"
                )}
            >
                {isOpen ? (
                    <X className="h-7 w-7 text-white" />
                ) : (
                    <div className="relative">
                        <span className="absolute -top-1 -right-1 flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400/80 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-yellow-400 border-2 border-blue-600"></span>
                        </span>
                        <Sparkles className="h-8 w-8 text-white" />
                    </div>
                )}
            </motion.button>
        </div>
    );
};

export default Chatbot;
