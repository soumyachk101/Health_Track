package middleware

import (
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"

	"healthtrack/internal/config"
)

// NewCORS enforces an explicit CORS allowlist plus the project's Cloudflare
// Workers account subdomain (*.soumya-chk101.workers.dev). Disallowed origins
// get 403.
func NewCORS(cfg *config.Config) gin.HandlerFunc {
	allowAll := false
	for _, o := range cfg.CORSOrigins {
		if o == "*" {
			allowAll = true
		}
	}

	isAllowed := func(origin string) bool {
		if origin == "" {
			return true
		}
		if allowAll {
			return true
		}
		for _, o := range cfg.CORSOrigins {
			if o == origin {
				return true
			}
		}
		u, err := url.Parse(origin)
		if err != nil {
			return false
		}
		h := u.Hostname()
		return h == "soumya-chk101.workers.dev" ||
			strings.HasSuffix(h, ".soumya-chk101.workers.dev")
	}

	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if !isAllowed(origin) {
			c.AbortWithStatus(403)
			return
		}

		if origin == "" {
			c.Header("Access-Control-Allow-Origin", "*")
		} else {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Access-Control-Allow-Credentials", "true")
		}
		c.Header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Accept,Accept-Encoding,Authorization,Content-Type,DNT,Origin,User-Agent,X-Requested-With,X-CSRFToken")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}
		c.Next()
	}
}
