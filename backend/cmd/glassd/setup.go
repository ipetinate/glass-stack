package main

import (
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

func printSetupLink(args []string, output io.Writer) error {
	flags := flag.NewFlagSet("setup-link", flag.ContinueOnError)
	address := flags.String("url", "http://127.0.0.1:8070", "GlassStack base URL")
	data := flags.String("data-dir", "/var/lib/glass-stack", "GlassStack data directory")
	if err := flags.Parse(args); err != nil {
		return err
	}
	origin, err := url.Parse(*address)
	if err != nil || origin == nil || (origin.Scheme != "http" && origin.Scheme != "https") ||
		origin.Host == "" || origin.User != nil || origin.RawQuery != "" || origin.Fragment != "" ||
		(origin.Path != "" && origin.Path != "/") {
		return fmt.Errorf("provide the HTTP or HTTPS base URL of this GlassStack instance")
	}
	token, err := os.ReadFile(filepath.Join(*data, "secrets", "bootstrap-token"))
	if os.IsNotExist(err) {
		return fmt.Errorf("setup token unavailable: start glassd first or check whether setup is complete")
	}
	if err != nil {
		return err
	}
	if strings.TrimSpace(string(token)) == "" {
		return fmt.Errorf("setup token is empty")
	}
	origin.Path = "/onboarding"
	origin.Fragment = url.Values{"bootstrap": {strings.TrimSpace(string(token))}}.Encode()
	_, err = fmt.Fprintln(output, origin.String())
	return err
}
