/**
 * [INPUT]: Reads the current pathname and navigation items from nav-config or the parent layout.
 * [OUTPUT]: Exports the MobileSidebar navigation drawer.
 * [POS]: Owns mobile menu visibility, Escape dismissal and the body scroll lock.
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
import { Menu, X, LogOut } from "lucide-react"
import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { useState, useEffect } from "react"
import { navItems } from "./nav-config"
import { logout } from "@/lib/api"
import { Button } from "@/components/ui/button"

interface MobileSidebarProps {
    items?: typeof navItems
}

export function MobileSidebar({ items = navItems }: MobileSidebarProps) {
    const pathname = usePathname()
    const [previousPathname, setPreviousPathname] = useState(pathname)
    const [isOpen, setIsOpen] = useState(false)
    if (pathname !== previousPathname) {
        setPreviousPathname(pathname)
        setIsOpen(false)
    }

    // Lock body scroll when sidebar is open
    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden'
        } else {
            document.body.style.overflow = 'unset'
        }
        return () => {
            document.body.style.overflow = 'unset'
        }
    }, [isOpen])

    // Close on Escape while the drawer is open
    useEffect(() => {
        if (!isOpen) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [isOpen])

    return (
        <div className="lg:hidden">
            {/* Mobile Header Trigger */}
            <div className="fixed top-0 left-0 right-0 h-16 bg-white border-b border-border z-40 flex items-center px-4 justify-between">
                <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-lg flex items-center justify-center">
                        <Image src="/logo.svg" alt="HealthTrack Logo" width={32} height={32} className="h-8 w-8" />
                    </div>
                    <span className="font-bold tracking-tight text-foreground text-lg">HealthTrack+</span>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setIsOpen(true)} aria-label="Open menu" aria-expanded={isOpen} aria-controls="mobile-sidebar">
                    <Menu className="h-6 w-6" />
                </Button>
            </div>

            {/* Overlay */}
            {isOpen && (
                <div
                    className="fixed inset-0 bg-black/50 z-50 backdrop-blur-sm transition-opacity"
                    onClick={() => setIsOpen(false)}
                    aria-hidden="true"
                />
            )}

            {/* Sidebar Content */}
            <div
                id="mobile-sidebar"
                role="dialog"
                aria-modal={isOpen ? true : undefined}
                aria-label="Navigation menu"
                aria-hidden={!isOpen}
                tabIndex={-1}
                className={`fixed inset-y-0 left-0 z-50 w-64 bg-white shadow-xl transform transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : '-translate-x-full'
                }`}
            >
                <div className="flex flex-col h-full">
                    <div className="p-4 border-b border-border/50 flex items-center justify-between">
                        <span className="font-bold text-lg">Menu</span>
                        <Button variant="ghost" size="icon" onClick={() => setIsOpen(false)} aria-label="Close menu">
                            <X className="h-5 w-5" />
                        </Button>
                    </div>

                    <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
                        {items.map((item) => {
                            const isActive = pathname.startsWith(item.href) || (item.href !== "/" && pathname.includes(item.href))

                            return (
                                <Link
                                    key={item.label}
                                    href={item.href}
                                    aria-current={isActive ? "page" : undefined}
                                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${isActive
                                        ? "bg-primary text-white shadow-md shadow-primary/20"
                                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                        }`}
                                >
                                    <item.icon className="h-4 w-4" />
                                    {item.label}
                                </Link>
                            )
                        })}
                    </nav>

                    <div className="p-4 border-t border-border/50">
                        <button
                            onClick={() => {
                                logout()
                            }}
                            className="flex w-full items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-destructive hover:bg-destructive/5 transition-colors"
                        >
                            <LogOut className="h-4 w-4" />
                            Log Out
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}

