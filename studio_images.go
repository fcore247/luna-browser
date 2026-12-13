package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"syscall"
	"time"

	wr "github.com/wailsapp/wails/v2/pkg/runtime"
)

// Pictures for the TV editor. The editor page cannot open a file picker inside the app's
// web view and cannot read pictures from other sites, so Luna does both and hands the
// editor the raw bytes; the editor scales them and stores them with ImportImage.

const studioPictureBytes = 16 << 20

// studioPicture checks the first bytes: only PNG, JPEG and WebP are accepted.
func studioPicture(b []byte) error {
	switch {
	case bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")),
		bytes.HasPrefix(b, []byte{0xff, 0xd8, 0xff}),
		len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return nil
	}
	return errors.New("Bitte ein PNG-, JPEG- oder WebP-Bild wählen")
}

// StudioPickPicture opens the macOS file dialog. An empty string means the person cancelled.
func (a *App) StudioPickPicture() (string, error) {
	p, err := wr.OpenFileDialog(a.ctx, wr.OpenDialogOptions{
		Title:   "Eigenes Bild wählen",
		Filters: []wr.FileFilter{{DisplayName: "Bilder (PNG, JPEG, WebP)", Pattern: "*.png;*.jpg;*.jpeg;*.webp"}},
	})
	if err != nil || p == "" {
		return "", err
	}
	info, err := os.Stat(p)
	if err != nil {
		return "", err
	}
	if info.Size() > studioPictureBytes {
		return "", errors.New("Das Bild ist größer als 16 MB")
	}
	b, err := os.ReadFile(p)
	if err != nil {
		return "", err
	}
	if err = studioPicture(b); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(b), nil
}

// publicOnly refuses connections to the home network or this computer, so a search
// result cannot make Luna fetch from local devices.
func publicOnly(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	ip := net.ParseIP(host)
	if ip == nil || ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsUnspecified() || ip.IsMulticast() || ip.IsInterfaceLocalMulticast() {
		return errors.New("Adresse im lokalen Netz")
	}
	return nil
}

var studioPictureClient = &http.Client{
	Timeout: 20 * time.Second,
	Transport: &http.Transport{
		Proxy:               nil,
		DialContext:         (&net.Dialer{Timeout: 8 * time.Second, Control: publicOnly}).DialContext,
		TLSHandshakeTimeout: 8 * time.Second,
	},
	CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) >= 4 || r.URL.Scheme != "https" {
			return errors.New("Weiterleitung nicht erlaubt")
		}
		return nil
	},
}

// StudioFetchPicture downloads a picture chosen in the editor's picture search (https only).
func (a *App) StudioFetchPicture(address string) (string, error) {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || len(address) > 4096 {
		return "", errors.New("Dieses Bild lässt sich nicht laden")
	}
	ctx, cancel := context.WithTimeout(a.ctx, 25*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "image/png,image/jpeg,image/webp;q=0.9,*/*;q=0.1")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh) Luna")
	resp, err := studioPictureClient.Do(req)
	if err != nil {
		return "", errors.New("Das Bild konnte nicht geladen werden")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", errors.New("Das Bild konnte nicht geladen werden")
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, studioPictureBytes+1))
	if err != nil {
		return "", err
	}
	if len(b) > studioPictureBytes {
		return "", errors.New("Das Bild ist größer als 16 MB")
	}
	if err = studioPicture(b); err != nil {
		return "", errors.New("Dieses Bild hat ein Format, das der Fernseher nicht zeigen kann")
	}
	return base64.StdEncoding.EncodeToString(b), nil
}
