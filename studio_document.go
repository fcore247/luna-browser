package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode"

	bolt "go.etcd.io/bbolt"
)

const studioVersion = 1
const studioMaxRevision = 9007199254740991 // Largest exact JavaScript integer.

type StudioItem struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Label string `json:"label"`
	X     int    `json:"x"`
	Y     int    `json:"y"`
	W     int    `json:"w"`
	H     int    `json:"h"`
	URL   string `json:"url,omitempty"`
	Logo  string `json:"logo,omitempty"`
	// Optional styling and behaviour, added after the first release.
	Color     string `json:"color,omitempty"`     // background, #rrggbb
	Color2    string `json:"color2,omitempty"`    // second gradient stop, #rrggbb
	TextColor string `json:"textColor,omitempty"` // #rrggbb
	Radius    *int   `json:"radius,omitempty"`    // 0..80, nil = native default
	Opacity   int    `json:"opacity,omitempty"`   // 10..100, 0 = 100
	FontSize  int    `json:"fontSize,omitempty"`  // 12..96, 0 = global size
	Image     string `json:"image,omitempty"`     // uploaded picture, sha256
	Hidden    bool   `json:"hidden,omitempty"`
	Action    string `json:"action,omitempty"` // page, app, url, item, channel
	Target    string `json:"target,omitempty"`
}

// StudioMenuEntry is one point of the TV's bottom menu. Entries with children
// open a sub menu; one level is supported.
type StudioMenuEntry struct {
	ID       string            `json:"id"`
	Label    string            `json:"label"`
	Icon     string            `json:"icon,omitempty"`
	Action   string            `json:"action,omitempty"`
	Target   string            `json:"target,omitempty"`
	Children []StudioMenuEntry `json:"children,omitempty"`
}
type StudioDraft struct {
	Version  int               `json:"version"`
	Revision int               `json:"revision"`
	Items    []StudioItem      `json:"items"`
	Menu     []StudioMenuEntry `json:"menu"`
	// Pages are the user's own pages; tiles and menu points open them with action "page".
	Pages []StudioPage `json:"pages,omitempty"`
	// Libraries are media libraries added by the person or an agent; tiles open them with
	// action "library". ard, zdf and arte are built into the TV and need no entry.
	Libraries []StudioLibrary `json:"libraries,omitempty"`
}

// StudioLibrary is a media library in the opennava.mediathek/1 format or a video RSS/Atom feed.
type StudioLibrary struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	URL   string `json:"url"`
	Color string `json:"color,omitempty"`
}

var builtinLibraries = map[string]bool{"ard": true, "zdf": true, "arte": true}
var libraryID = regexp.MustCompile("^[a-z0-9][a-z0-9-]{1,30}$")

func validLibraries(libraries []StudioLibrary) error {
	if len(libraries) > 12 {
		return errors.New("Höchstens 12 eigene Mediatheken")
	}
	ids := map[string]bool{}
	for _, l := range libraries {
		if !libraryID.MatchString(l.ID) || builtinLibraries[l.ID] || ids[l.ID] {
			return errors.New("Ungültige Kennung der Mediathek: Kleinbuchstaben, Ziffern und Bindestriche, eindeutig")
		}
		ids[l.ID] = true
		if n := strings.TrimSpace(l.Name); n == "" || len(l.Name) > 60 || strings.IndexFunc(l.Name, unicode.IsControl) >= 0 {
			return errors.New("Name der Mediathek: 1–60 Zeichen")
		}
		if !validStudioURL(l.URL) || !strings.HasPrefix(l.URL, "https://") {
			return errors.New("Die Mediathek braucht eine https-Adresse (opennava.mediathek/1 oder RSS/Atom)")
		}
		if l.Color != "" && !hexColor.MatchString(l.Color) {
			return errors.New("Farbe als #rrggbb")
		}
	}
	return nil
}

// StudioPage is a page of tiles the user made, opened from a tile or the menu.
type StudioPage struct {
	ID    string       `json:"id"`
	Title string       `json:"title"`
	Items []StudioItem `json:"items"`
}

func defaultMenu() []StudioMenuEntry {
	return []StudioMenuEntry{
		{ID: "start", Label: "Start", Action: "page", Target: "home"},
		{ID: "watchlist", Label: "Merkliste", Action: "page", Target: "watchlist"},
		{ID: "apps", Label: "Apps", Action: "page", Target: "apps"},
		{ID: "settings", Label: "Einstellungen", Action: "page", Target: "settings"},
	}
}

type StudioBackend struct{ root string }

func studioBackend() (*StudioBackend, error) {
	root, err := userProfileRoot()
	return &StudioBackend{root}, err
}
func (s *StudioBackend) transact(fn func(*bolt.Bucket) error) error {
	if err := os.MkdirAll(s.root, 0700); err != nil {
		return err
	}
	db, err := bolt.Open(filepath.Join(s.root, "opennava-studio.db"), 0600, &bolt.Options{Timeout: 2 * time.Second})
	if err != nil {
		return err
	}
	defer db.Close()
	return db.Update(func(tx *bolt.Tx) error {
		b, e := tx.CreateBucketIfNotExists([]byte("studio-v1"))
		if e != nil {
			return e
		}
		return fn(b)
	})
}
func readDraft(b *bolt.Bucket) (StudioDraft, error) {
	d := StudioDraft{Version: studioVersion, Items: []StudioItem{}, Menu: defaultMenu()}
	if raw := b.Get([]byte("draft")); raw != nil {
		if err := json.Unmarshal(raw, &d); err != nil {
			return d, err
		}
		if d.Version != studioVersion {
			return d, errors.New("Entwurfsversion wird von dieser Luna-Version nicht unterstützt")
		}
		if d.Revision < 0 || d.Revision > studioMaxRevision {
			return d, errors.New("Ungültige Entwurfsrevision")
		}
		if d.Menu == nil {
			d.Menu = defaultMenu()
		}
		if err := validMenu(d.Menu); err != nil {
			return d, err
		}
		if err := validPages(b, d.Pages); err != nil {
			return d, err
		}
		if err := validLibraries(d.Libraries); err != nil {
			return d, err
		}
		d.Items = withSearch(d.Items)
		return d, validItems(b, d.Items)
	}
	d.Items = defaultItems()
	return d, nil
}

// defaultItems is the original OpenNava start screen: three large tiles in a row, each two by
// two cells of the editor's six by three tile grid (x 64, y 124, 1152 × 500, 16 px gaps).
func defaultItems() []StudioItem {
	var items []StudioItem
	for i, kind := range []string{"live", "library", "youtube"} {
		items = append(items, StudioItem{ID: kind, Kind: kind, Label: []string{"Live-TV", "Mediatheken", "YouTube"}[i], X: []int{64, 453, 843}[i], Y: 124, W: 373, H: 328})
	}
	return append(items, searchTile())
}
func (s *StudioBackend) GetDraft() (d StudioDraft, err error) {
	err = s.transact(func(b *bolt.Bucket) error { var e error; d, e = readDraft(b); return e })
	return
}

var studioID = regexp.MustCompile("^[A-Za-z0-9_-]{1,70}$")
var logoHash = regexp.MustCompile("^[a-f0-9]{64}$")

func validStudioURL(value string) bool {
	if len(value) > 2048 || strings.Contains(value, "\\") || strings.IndexFunc(value, func(r rune) bool {
		return unicode.IsSpace(r) || unicode.IsControl(r)
	}) >= 0 {
		return false
	}
	u, err := url.Parse(value)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" && u.User == nil && u.Opaque == ""
}

var hexColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")
var androidPackage = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$`)

// studioBrands are the vector logos the editor can draw itself.
var studioBrands = map[string]bool{
	"ard": true, "zdf": true, "arte": true, "netflix": true, "youtube": true, "prime": true,
	"disney": true, "spotify": true, "appletv": true, "twitch": true, "plex": true,
	"dazn": true, "rtlplus": true, "joyn": true, "paramount": true, "max": true,
	"kodi": true, "vlc": true, "tagesschau": true, "sky": true,
}
var studioPages = map[string]bool{
	"home": true, "watchlist": true, "apps": true, "settings": true, "live": true,
	"library": true, "youtube": true, "search": true, "programme": true,
}
var studioIcons = map[string]bool{
	"": true, "home": true, "bookmark": true, "apps": true, "settings": true, "tv": true,
	"play": true, "search": true, "star": true, "heart": true, "music": true, "film": true,
	"grid": true, "clock": true, "globe": true, "folder": true,
}

// validAction checks what happens when an item or menu point is chosen.
func validAction(action, target string) error {
	switch action {
	case "":
		if target != "" {
			return errors.New("Ziel ohne Aktion")
		}
	case "page":
		if !studioPages[target] && !customPageID.MatchString(target) {
			return errors.New("Unbekannte Seite")
		}
	case "app":
		if !studioBrands[target] && !androidPackage.MatchString(target) {
			return errors.New("App-Kennung ungültig")
		}
	case "url":
		if !validStudioURL(target) {
			return errors.New("Absolute HTTP(S)-Adresse erforderlich")
		}
	case "library":
		if !builtinLibraries[target] && !libraryID.MatchString(target) {
			return errors.New("Unbekannte Mediathek")
		}
	case "item":
		if !studioID.MatchString(target) {
			return errors.New("Ungültiges Element als Ziel")
		}
	case "channel":
		if t := strings.TrimSpace(target); t == "" || len(target) > 80 || strings.IndexFunc(target, unicode.IsControl) >= 0 {
			return errors.New("Sendername ungültig")
		}
	default:
		return errors.New("Unbekannte Aktion")
	}
	return nil
}

var customPageID = regexp.MustCompile("^p-[a-z0-9]{2,20}$")

func validPages(b *bolt.Bucket, pages []StudioPage) error {
	if len(pages) > 8 {
		return errors.New("Höchstens 8 eigene Seiten")
	}
	ids := map[string]bool{}
	for _, p := range pages {
		if !customPageID.MatchString(p.ID) || ids[p.ID] {
			return errors.New("Ungültige Seitenkennung")
		}
		ids[p.ID] = true
		if t := strings.TrimSpace(p.Title); t == "" || len(p.Title) > 40 {
			return errors.New("Seitentitel 1–40 Zeichen")
		}
		if p.Items == nil {
			return errors.New("Seite ohne Elementliste")
		}
		if err := validItems(b, p.Items); err != nil {
			return err
		}
	}
	return nil
}

func validMenu(menu []StudioMenuEntry) error {
	if len(menu) == 0 || len(menu) > 8 {
		return errors.New("1 bis 8 Menüpunkte")
	}
	ids := map[string]bool{}
	var check func(e StudioMenuEntry, child bool) error
	check = func(e StudioMenuEntry, child bool) error {
		if !studioID.MatchString(e.ID) || ids[e.ID] {
			return errors.New("Ungültige Menükennung")
		}
		ids[e.ID] = true
		if l := strings.TrimSpace(e.Label); l == "" || len(e.Label) > 40 {
			return errors.New("Menübeschriftung 1–40 Zeichen")
		}
		if !studioIcons[e.Icon] {
			return errors.New("Unbekanntes Menü-Symbol")
		}
		if err := validAction(e.Action, e.Target); err != nil {
			return err
		}
		if child {
			if len(e.Children) > 0 {
				return errors.New("Untermenüs haben nur eine Ebene")
			}
			if e.Action == "" {
				return errors.New("Untermenüpunkt braucht eine Aktion")
			}
			return nil
		}
		if len(e.Children) > 12 {
			return errors.New("Höchstens 12 Untermenüpunkte")
		}
		if len(e.Children) == 0 && e.Action == "" {
			return errors.New("Menüpunkt braucht eine Aktion oder Untermenüpunkte")
		}
		for _, c := range e.Children {
			if err := check(c, true); err != nil {
				return err
			}
		}
		return nil
	}
	for _, e := range menu {
		if err := check(e, false); err != nil {
			return err
		}
	}
	return nil
}

// searchTile is the TV's search field as a tile. It can be moved and made smaller (down to
// one cell) but never removed from the start screen, and own pages have none.
func searchTile() StudioItem {
	return StudioItem{ID: "search", Kind: "search", Label: "Suche", X: 259, Y: 468, W: 762, H: 156}
}

// withSearch adds the search tile to start screens saved before it could be moved.
func withSearch(items []StudioItem) []StudioItem {
	for _, v := range items {
		if v.Kind == "search" {
			return items
		}
	}
	return append(items, searchTile())
}

// searchRules: exactly one visible search tile on the start screen, none on own pages.
func searchRules(items []StudioItem, pages []StudioPage) error {
	n := 0
	for _, v := range items {
		if v.Kind == "search" {
			n++
			if v.Hidden || v.Action != "" || v.Image != "" {
				return errors.New("Das Suchfeld lässt sich verschieben und verkleinern, aber nicht ausblenden oder umbelegen")
			}
		}
	}
	if n != 1 {
		return errors.New("Das Suchfeld lässt sich verschieben, aber nicht löschen: genau ein Element mit kind search auf der Startseite")
	}
	for _, p := range pages {
		for _, v := range p.Items {
			if v.Kind == "search" {
				return errors.New("Das Suchfeld gehört auf die Startseite")
			}
		}
	}
	return nil
}

func validItems(b *bolt.Bucket, items []StudioItem) error {
	if items == nil || len(items) > 48 {
		return errors.New("Höchstens 48 Elemente")
	}
	ids := map[string]bool{}
	for _, v := range items {
		if !studioID.MatchString(v.ID) || ids[v.ID] || len(v.Label) > 256 || (v.Kind != "image" && strings.TrimSpace(v.Label) == "") {
			return errors.New("Ungültige Kennung oder Beschriftung")
		}
		ids[v.ID] = true
		if v.X < 0 || v.Y < 0 || v.X > 1280 || v.Y > 720 || v.W < 80 || v.W > 1280-v.X || v.H < 48 || v.H > 720-v.Y {
			return errors.New("Element außerhalb der Zeichenfläche")
		}
		switch v.Kind {
		case "live", "library", "youtube", "text", "clock", "date", "link", "logo", "app", "image", "myapps", "search":
		default:
			return errors.New("Unbekannter Elementtyp")
		}
		if v.Kind == "link" {
			if !validStudioURL(v.URL) {
				return errors.New("Absolute HTTP(S)-Adresse erforderlich")
			}
		} else if v.URL != "" {
			return errors.New("URL nur für Links")
		}
		if v.Kind == "logo" || (v.Kind == "app" && !(v.Action == "library" && v.Logo == "")) {
			if !studioBrands[v.Logo] && (!logoHash.MatchString(v.Logo) || b.Get([]byte("image:"+v.Logo)) == nil) {
				return errors.New("Logo unbekannt")
			}
		} else if v.Logo != "" {
			return errors.New("Logo nur für Logo- und App-Elemente")
		}
		for _, c := range []string{v.Color, v.Color2, v.TextColor} {
			if c != "" && !hexColor.MatchString(c) {
				return errors.New("Farbe muss #rrggbb sein")
			}
		}
		if v.Radius != nil && (*v.Radius < 0 || *v.Radius > 80) {
			return errors.New("Eckenradius 0–80")
		}
		if v.Opacity != 0 && (v.Opacity < 10 || v.Opacity > 100) {
			return errors.New("Deckkraft 10–100")
		}
		if v.FontSize != 0 && (v.FontSize < 12 || v.FontSize > 96) {
			return errors.New("Schriftgröße 12–96")
		}
		if v.Image != "" && (!logoHash.MatchString(v.Image) || b.Get([]byte("image:"+v.Image)) == nil) {
			return errors.New("Bild unbekannt")
		}
		if v.Kind == "image" && v.Image == "" {
			return errors.New("Bild-Element braucht ein Bild")
		}
		if err := validAction(v.Action, v.Target); err != nil {
			return err
		}
	}
	return nil
}
func (s *StudioBackend) apply(rev int, items []StudioItem, agent bool) (StudioDraft, error) {
	return s.applyDocument(rev, items, nil, nil, agent)
}

// applyDocument replaces the items and, when menu is given, the menu.
func (s *StudioBackend) applyDocument(rev int, items []StudioItem, menu *[]StudioMenuEntry, pages *[]StudioPage, agent bool) (d StudioDraft, err error) {
	err = s.transact(func(b *bolt.Bucket) error {
		if agent && !bytes.Equal(b.Get([]byte("allow-agent")), []byte{1}) {
			return errors.New("Studio-Schreibzugriff ist ausgeschaltet")
		}
		current, e := readDraft(b)
		if e != nil {
			return e
		}
		if rev != current.Revision {
			return errors.New("Revision veraltet. Entwurf erneut lesen.")
		}
		if rev >= studioMaxRevision {
			return errors.New("Entwurfsrevision kann nicht weiter erhöht werden")
		}
		if e = validItems(b, items); e != nil {
			return e
		}
		next := current.Menu
		if menu != nil {
			if e = validMenu(*menu); e != nil {
				return e
			}
			next = *menu
		}
		nextPages := current.Pages
		if pages != nil {
			if e = validPages(b, *pages); e != nil {
				return e
			}
			nextPages = *pages
		}
		if e = searchRules(items, nextPages); e != nil {
			return e
		}
		d = StudioDraft{studioVersion, rev + 1, items, next, nextPages, current.Libraries}
		raw, e := json.Marshal(d)
		if e != nil {
			return e
		}
		return b.Put([]byte("draft"), raw)
	})
	return
}

// SaveLibraries replaces the list of own media libraries (from the editor or, with agent
// set, from an MCP agent that has Studio write consent).
func (s *StudioBackend) SaveLibraries(rev int, libraries []StudioLibrary) (StudioDraft, error) {
	return s.applyLibraries(rev, libraries, false)
}
func (s *StudioBackend) applyLibraries(rev int, libraries []StudioLibrary, agent bool) (d StudioDraft, err error) {
	if libraries == nil {
		libraries = []StudioLibrary{}
	}
	err = s.transact(func(b *bolt.Bucket) error {
		if agent && !bytes.Equal(b.Get([]byte("allow-agent")), []byte{1}) {
			return errors.New("Studio-Schreibzugriff ist ausgeschaltet")
		}
		current, e := readDraft(b)
		if e != nil {
			return e
		}
		if rev != current.Revision {
			return errors.New("Revision veraltet. Entwurf erneut lesen.")
		}
		if rev >= studioMaxRevision {
			return errors.New("Entwurfsrevision kann nicht weiter erhöht werden")
		}
		if e = validLibraries(libraries); e != nil {
			return e
		}
		d = current
		d.Revision = rev + 1
		d.Libraries = libraries
		raw, e := json.Marshal(d)
		if e != nil {
			return e
		}
		return b.Put([]byte("draft"), raw)
	})
	return
}
func (s *StudioBackend) SaveDraft(rev int, items []StudioItem) (StudioDraft, error) {
	return s.apply(rev, items, false)
}

// SaveDocument stores items and the menu together as one revision.
func (s *StudioBackend) SaveDocument(rev int, items []StudioItem, menu []StudioMenuEntry, pages []StudioPage) (StudioDraft, error) {
	if pages == nil {
		pages = []StudioPage{}
	}
	return s.applyDocument(rev, items, &menu, &pages, false)
}
func (s *StudioBackend) AgentAllowed() (on bool, err error) {
	err = s.transact(func(b *bolt.Bucket) error { on = bytes.Equal(b.Get([]byte("allow-agent")), []byte{1}); return nil })
	return
}
func (s *StudioBackend) SetAgentAllowed(on bool) error {
	return s.transact(func(b *bolt.Bucket) error {
		if on {
			return b.Put([]byte("allow-agent"), []byte{1})
		}
		return b.Delete([]byte("allow-agent"))
	})
}
func (s *StudioBackend) ImportLogo(encoded string) (string, error) {
	return s.importPNG(encoded, 700000, 1024)
}

// ImportImage stores a larger picture (tile background or image element).
func (s *StudioBackend) ImportImage(encoded string) (string, error) {
	return s.importPNG(encoded, 6000000, 1920)
}
func (s *StudioBackend) importPNG(encoded string, maxEncoded, maxSide int) (string, error) {
	if len(encoded) > maxEncoded {
		return "", errors.New("Bild zu groß")
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", err
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width > maxSide || cfg.Height > maxSide {
		return "", fmt.Errorf("PNG bis %d × %d erforderlich", maxSide, maxSide)
	}
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", err
	}
	var clean bytes.Buffer
	if err = png.Encode(&clean, img); err != nil {
		return "", err
	}
	id := fmt.Sprintf("%x", sha256.Sum256(clean.Bytes()))
	err = s.transact(func(b *bolt.Bucket) error { return b.Put([]byte("image:"+id), clean.Bytes()) })
	return id, err
}
func (s *StudioBackend) ReadLogo(id string) (string, error) {
	if !logoHash.MatchString(id) {
		return "", errors.New("Logo-ID ungültig")
	}
	var value string
	err := s.transact(func(b *bolt.Bucket) error {
		raw := b.Get([]byte("image:" + id))
		if raw == nil {
			return errors.New("Logo fehlt")
		}
		value = base64.StdEncoding.EncodeToString(raw)
		return nil
	})
	return value, err
}
