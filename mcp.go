package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"sync/atomic"

	"browser-mac/internal/browsermcp"
	"browser-mac/internal/spotifyapi"
	"browser-mac/internal/web"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	wr "github.com/wailsapp/wails/v2/pkg/runtime"
	"time"
)

type mcpResponse struct {
	value json.RawMessage
	err   string
}
type mcpPending struct {
	ctx context.Context
	ch  chan mcpResponse
}
type mcpBridge struct {
	mu      sync.Mutex
	next    atomic.Uint64
	pending map[string]mcpPending
}

func (a *App) MCPStatus() browsermcp.Status { return a.mcpServer.Status() }
func (a *App) MCPConfigure(on bool) (browsermcp.Status, error) {
	// Einschalten gibt der KI Zugriff auf den Browser: erst Touch ID (oder Passwort) des Mac-Nutzers.
	// Der Zugangsschlüssel entsteht pro Installation zufällig beim ersten Einschalten.
	if on && !a.mcpServer.Status().Enabled {
		ok, err := web.Authenticate(a.label("Luna: KI-Zugriff (MCP) einschalten"))
		if err != nil {
			return a.mcpServer.Status(), err
		}
		if !ok {
			return a.mcpServer.Status(), errors.New("Bestätigung abgebrochen. MCP bleibt ausgeschaltet.")
		}
	}
	err := a.mcpServer.Configure(on)
	if err == nil && !on && a.chat != nil {
		a.chat.CancelAll()
	}
	return a.mcpServer.Status(), err
}
func (a *App) MCPCopySetup() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return wr.ClipboardSetText(a.ctx, browsermcp.SetupPrompt(exe))
}
func (a *App) MCPSetupPrompt() string { exe, _ := os.Executable(); return browsermcp.SetupPrompt(exe) }
func (a *App) MCPCommandActive(id string) bool {
	a.mcpBridge.mu.Lock()
	defer a.mcpBridge.mu.Unlock()
	p, ok := a.mcpBridge.pending[id]
	return ok && p.ctx.Err() == nil
}
func (a *App) MCPReply(id, result, message string) {
	a.mcpBridge.mu.Lock()
	p, ok := a.mcpBridge.pending[id]
	a.mcpBridge.mu.Unlock()
	if ok {
		select {
		case p.ch <- mcpResponse{json.RawMessage(result), message}:
		default:
		}
	}
}
func (a *App) mcpUI(ctx context.Context, name string, args map[string]any) (any, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	id := fmt.Sprint(a.mcpBridge.next.Add(1))
	ch := make(chan mcpResponse, 1)
	a.mcpBridge.mu.Lock()
	a.mcpBridge.pending[id] = mcpPending{ctx, ch}
	a.mcpBridge.mu.Unlock()
	defer func() { a.mcpBridge.mu.Lock(); delete(a.mcpBridge.pending, id); a.mcpBridge.mu.Unlock() }()
	event, _ := json.Marshal(map[string]any{"id": id, "name": name, "args": args})
	a.emit("mcp-command", string(event))
	select {
	case <-ctx.Done():
		return nil, errors.New("Browser nicht bereit oder MCP wurde deaktiviert. Aktion nicht automatisch wiederholen; Zustand zuerst prüfen.")
	case r := <-ch:
		if r.err != "" {
			return nil, errors.New(r.err)
		}
		var value any
		err := json.Unmarshal(r.value, &value)
		return value, err
	}
}
func (a *App) mcpDispatch(ctx context.Context, name string, args map[string]any) (any, error) {
	switch name {
	case "opennava_settings_get", "opennava_settings_update":
		backend, err := studioBackend()
		if err != nil {
			return nil, err
		}
		if name == "opennava_settings_get" {
			return backend.GetSettings()
		}
		raw, err := json.Marshal(args)
		if err != nil {
			return nil, err
		}
		var settings NavaSettings
		if err = json.Unmarshal(raw, &settings); err != nil {
			return nil, err
		}
		return backend.applySettings(settings.Revision, settings, true)
	case "opennava_studio_libraries":
		backend, err := studioBackend()
		if err != nil {
			return nil, err
		}
		raw, err := json.Marshal(args)
		if err != nil {
			return nil, err
		}
		var change struct {
			Revision  int
			Libraries []StudioLibrary
		}
		if err = json.Unmarshal(raw, &change); err != nil {
			return nil, err
		}
		return backend.applyLibraries(change.Revision, change.Libraries, true)
	case "opennava_studio_get_draft", "opennava_studio_apply_edits":
		backend, err := studioBackend()
		if err != nil {
			return nil, err
		}
		if name == "opennava_studio_get_draft" {
			return backend.GetDraft()
		}
		raw, err := json.Marshal(args)
		if err != nil {
			return nil, err
		}
		var change struct {
			Revision int
			Items    []StudioItem
			Menu     *[]StudioMenuEntry
			Pages    *[]StudioPage
		}
		if err = json.Unmarshal(raw, &change); err != nil {
			return nil, err
		}
		return backend.applyDocument(change.Revision, change.Items, change.Menu, change.Pages, true)
	case "browser_page_monitors":
		if a.pageMonitors == nil {
			return nil, errors.New("Seitenüberwachung nicht verfügbar")
		}
		action, _ := args["action"].(string)
		switch action {
		case "list":
			return a.pageMonitors.List(), nil
		case "add":
			url, _ := args["url"].(string)
			minutes, _ := args["interval_minutes"].(float64)
			source, _ := args["source"].(string)
			selector, _ := args["selector"].(string)
			watch, err := a.pageMonitors.AddSource(url, int(minutes), source, selector)
			if err != nil {
				return nil, err
			}
			if refresh, ok := args["auto_refresh"].(bool); ok {
				if _, err = a.pageMonitors.Edit(watch.ID, watch.Interval, refresh); err != nil {
					return nil, err
				}
				watch.AutoRefresh = &refresh
			}
			return watch, nil
		case "update":
			id, _ := args["id"].(string)
			for _, watch := range a.pageMonitors.List() {
				if watch.ID == id {
					minutes := watch.Interval
					if value, ok := args["interval_minutes"].(float64); ok {
						minutes = int(value)
					}
					refresh := watch.RefreshEnabled()
					if value, ok := args["auto_refresh"].(bool); ok {
						refresh = value
					}
					return a.pageMonitors.Edit(id, minutes, refresh)
				}
			}
			return nil, errors.New("Überwachung nicht gefunden")
		case "pause", "resume", "remove", "check":
			id, _ := args["id"].(string)
			return a.pageMonitors.Update(id, action)
		default:
			return nil, errors.New("Ungültige Überwachungsaktion")
		}
	case "browser_play_song":
		song, _ := args["song"].(string)
		artist, _ := args["artist"].(string)
		ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
		defer cancel()
		track, err := spotifyapi.PlaySong(ctx, song, artist, a.spotifyAPI.Search, a.SpotifyPlay)
		if err != nil {
			return nil, err
		}
		return map[string]any{"playback_requested": true, "track": track}, nil
	case "browser_spotify":
		action, _ := args["action"].(string)
		value, _ := args["value"].(float64)
		if action == "status" {
			return map[string]any{"player": a.SpotifyState(), "account": a.SpotifyAPIStatus()}, nil
		}
		if action == "play_uri" {
			uri, _ := args["uri"].(string)
			return map[string]bool{"ok": true}, a.SpotifyPlay(uri)
		}
		return map[string]bool{"ok": true}, a.SpotifyCommand(action, value)
	case "browser_sonos":
		if args["action"] == "status" {
			return a.SonosStatus(), nil
		}
		enabled, ok := args["enabled"].(bool)
		if !ok {
			return nil, errors.New("enabled ist erforderlich")
		}
		raw, ok := args["selected"].([]any)
		if !ok {
			return nil, errors.New("selected ist erforderlich")
		}
		ids := []string{}
		for _, id := range raw {
			v, ok := id.(string)
			if !ok {
				return nil, errors.New("Ungültige Geräte-ID")
			}
			ids = append(ids, v)
		}
		return a.SonosConfigure(enabled, ids)
	case "browser_screenshot":
		target, err := a.mcpUI(ctx, "capture_target", args)
		if err != nil {
			return nil, err
		}
		obj, ok := target.(map[string]any)
		if !ok {
			return nil, errors.New("Kein Aufnahmeziel")
		}
		id, ok := obj["id"].(float64)
		if !ok {
			return nil, errors.New("Ungültiges Aufnahmeziel")
		}
		b64, err := a.Screenshot(int(id))
		if err != nil {
			return nil, err
		}
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.ImageContent{Data: mustDecodeImage(b64), MIMEType: "image/jpeg"}}}, nil
	}
	return a.mcpUI(ctx, name, args)
}
func (a *App) MCPPage(tab int, params string) (any, error) {
	if len(params) > 65536 {
		return nil, errors.New("Anfrage zu groß")
	}
	var args map[string]any
	if json.Unmarshal([]byte(params), &args) != nil {
		return nil, errors.New("Ungültige Parameter")
	}
	action, _ := args["action"].(string)
	switch action {
	case "read", "click", "fill", "select", "scroll":
	default:
		return nil, errors.New("Ungültige Aktion")
	}
	frame := 0
	if raw, ok := args["frame_id"]; ok && raw != nil {
		value, ok := raw.(float64)
		if !ok || value < 1 || value > 64 || value != float64(int(value)) {
			return nil, errors.New("frame_id muss eine Zahl aus der Liste frames sein")
		}
		frame = int(value)
	}
	delete(args, "frame_id")
	payload, _ := json.Marshal(args)
	script := strings.Replace(pageControl, "export function", "function", 1) + "\nJSON.stringify(lunaPageAction(" + string(payload) + "));"
	var result string
	var err error
	if frame > 0 {
		// Liste erneuern, damit frame_id zur aktuellen Seite passt.
		if _, err = web.Frames(tab); err != nil {
			return nil, err
		}
		result, err = web.EvaluateInFrame(tab, frame, script)
	} else {
		result, err = web.Evaluate(tab, script)
	}
	if err != nil {
		return nil, err
	}
	var out map[string]any
	if err = json.Unmarshal([]byte(result), &out); err != nil {
		return nil, err
	}
	if message, ok := out["error"].(string); ok {
		return nil, errors.New(message)
	}
	if action == "read" && frame == 0 {
		// Unterframes (z. B. eingebettete Lerninhalte) stehen separat; mit frame_id lassen sie sich lesen und bedienen.
		if raw, err := web.Frames(tab); err == nil {
			var frames []map[string]any
			if json.Unmarshal([]byte(raw), &frames) == nil && len(frames) > 0 {
				out["frames"] = frames
			}
		}
	}
	return out, nil
}

func mustDecodeImage(s string) []byte { b, _ := base64.StdEncoding.DecodeString(s); return b }
