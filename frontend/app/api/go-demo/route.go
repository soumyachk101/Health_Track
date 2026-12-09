/*
 * [INPUT]: Uses net/http to write the response.
 * [OUTPUT]: Exports GET for /api/go-demo.
 * [POS]: Serves a fixed JSON response from the frontend Go route.
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
package route

import "net/http"

func GET(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"runtime":"go"}`))
}
