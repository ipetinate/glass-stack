package main

import (
	"bytes"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrintSetupLinkKeepsTokenInFragment(t *testing.T) {
	data := t.TempDir()
	dir := filepath.Join(data, "secrets")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "bootstrap-token"), []byte("test+token\n"), 0600); err != nil {
		t.Fatal(err)
	}
	var result bytes.Buffer
	if err := printSetupLink([]string{"--data-dir", data, "--url", "https://glass.example"}, &result); err != nil {
		t.Fatal(err)
	}
	link, err := url.Parse(strings.TrimSpace(result.String()))
	if err != nil {
		t.Fatal(err)
	}
	fragment, err := url.ParseQuery(link.Fragment)
	if err != nil {
		t.Fatal(err)
	}
	if link.Host != "glass.example" || link.RequestURI() != "/onboarding" || fragment.Get("bootstrap") != "test+token" {
		t.Fatalf("unexpected setup link: %s", link)
	}
}
