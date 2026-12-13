package main

// Connection between Luna and one OpenNava TV on the home network.
//
// Pairing: the TV shows a six digit code. Luna sends its Ed25519 public key with an
// HMAC over the key and the TV id, keyed by that code. The TV keeps only the public key.
// Every later request (read state, send layout) is signed with Luna's private key and
// carries a counter the TV has not seen before, so a recorded request cannot be replayed.

import (
	"bytes"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	bolt "go.etcd.io/bbolt"
)

const tvPort = "38417"

type TVStatus struct {
	Paired    bool   `json:"paired"`
	Address   string `json:"address"`
	Device    string `json:"device"`
	Reachable bool   `json:"reachable"`
}

type TVSync struct {
	Draft   StudioDraft       `json:"draft"`
	Screens map[string]string `json:"screens"` // page id -> base64 JPEG of the real TV page
	// PhoneApps are the apps pinned in the OpenNava phone app; the "myapps" tile shows them.
	PhoneApps []string `json:"phoneApps"`
	Adopted   bool     `json:"adopted"`
	Dirty     bool     `json:"dirty"` // local changes that are not on the TV yet
}

type tvLayout struct {
	Items     []StudioItem      `json:"items"`
	Menu      []StudioMenuEntry `json:"menu"`
	Pages     []StudioPage      `json:"pages,omitempty"`
	Libraries []StudioLibrary   `json:"libraries,omitempty"`
	UTCOffset int               `json:"utcOffset"`
}

// tvAddress accepts an address on the local network only, with an optional port.
func tvAddress(value string) (string, error) {
	value = strings.TrimSpace(value)
	host, port, err := net.SplitHostPort(value)
	if err != nil {
		host, port = value, tvPort
	}
	ip := net.ParseIP(host)
	if ip == nil || !(ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast()) {
		return "", errors.New("Bitte die IP-Adresse des Fernsehers im Heimnetz eingeben, z. B. 192.168.178.40")
	}
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 {
		return "", errors.New("Ungültiger TV-Port")
	}
	return net.JoinHostPort(ip.String(), strconv.FormatUint(n, 10)), nil
}

// Keep pairing, screen data and signed layouts on the selected LAN host.
func localTVClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout:       timeout,
		Transport:     &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

var tvClient = localTVClient(25 * time.Second)
var tvStatusClient = localTVClient(3 * time.Second)

func tvCall(address, path string, body any) ([]byte, error) {
	address, err := tvAddress(address)
	if err != nil {
		return nil, err
	}
	var req *http.Request
	if body == nil {
		req, err = http.NewRequest("GET", "http://"+address+path, nil)
	} else {
		raw, e := json.Marshal(body)
		if e != nil {
			return nil, e
		}
		if len(raw) > 14<<20 {
			return nil, errors.New("Das TV-Layout ist zu groß. Bitte weniger oder kleinere Bilder verwenden.")
		}
		req, err = http.NewRequest("POST", "http://"+address+path, bytes.NewReader(raw))
		if err == nil {
			req.Header.Set("Content-Type", "application/json")
		}
	}
	if err != nil {
		return nil, err
	}
	res, err := tvClient.Do(req)
	if err != nil {
		return nil, errors.New("Fernseher nicht erreichbar. Ist OpenNava auf dem Fernseher geöffnet und im selben WLAN?")
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 32<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode != 200 {
		var e struct{ Error string }
		json.Unmarshal(data, &e)
		return nil, errors.New(tvError(e.Error))
	}
	return data, nil
}

func tvError(code string) string {
	switch code {
	case "wrong code":
		return "Der Code stimmt nicht. Bitte den Code vom Fernseher erneut eingeben."
	case "code expired":
		return "Der Code ist abgelaufen. Auf dem Fernseher wird jetzt ein neuer angezeigt."
	case "not paired":
		return "Der Fernseher ist nicht mehr gekoppelt. Bitte neu verbinden."
	case "signature invalid":
		return "Der Fernseher kennt diesen Luna-Browser nicht mehr. Bitte neu verbinden."
	case "stale layout", "stale request":
		return "Der Fernseher hat eine neuere Anfrage gesehen. Bitte erneut versuchen."
	case "":
		return "Der Fernseher hat die Anfrage abgelehnt."
	}
	return "Der Fernseher hat die Anfrage abgelehnt: " + code
}

func (s *StudioBackend) signingKey(b *bolt.Bucket) (ed25519.PrivateKey, error) {
	seed := b.Get([]byte("tv-signing-seed"))
	if len(seed) != ed25519.SeedSize {
		seed = make([]byte, ed25519.SeedSize)
		if _, err := rand.Read(seed); err != nil {
			return nil, err
		}
		if err := b.Put([]byte("tv-signing-seed"), seed); err != nil {
			return nil, err
		}
	}
	return ed25519.NewKeyFromSeed(append([]byte{}, seed...)), nil
}

// nextCounter is strictly increasing across restarts and re-pairings.
func nextCounter(b *bolt.Bucket) (uint64, error) {
	var last uint64
	if raw := b.Get([]byte("tv-counter")); len(raw) == 8 {
		last = binary.BigEndian.Uint64(raw)
	}
	next := uint64(time.Now().UnixMilli())
	if next <= last {
		next = last + 1
	}
	buf := make([]byte, 8)
	binary.BigEndian.PutUint64(buf, next)
	return next, b.Put([]byte("tv-counter"), buf)
}

func (s *StudioBackend) tvTarget() (address, device string, key ed25519.PrivateKey, err error) {
	err = s.transact(func(b *bolt.Bucket) error {
		address, device = string(b.Get([]byte("tv-address"))), string(b.Get([]byte("tv-device")))
		if address == "" || device == "" {
			return errors.New("Kein Fernseher verbunden")
		}
		var e error
		key, e = s.signingKey(b)
		return e
	})
	return
}

func (s *StudioBackend) signed(device string, key ed25519.PrivateKey, payload map[string]any) (map[string]string, error) {
	var counter uint64
	if err := s.transact(func(b *bolt.Bucket) error { var e error; counter, e = nextCounter(b); return e }); err != nil {
		return nil, err
	}
	payload["v"] = 1
	payload["counter"] = counter
	payload["device"] = device
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	return map[string]string{
		"payload": base64.StdEncoding.EncodeToString(raw),
		"sig":     base64.StdEncoding.EncodeToString(ed25519.Sign(key, raw)),
	}, nil
}

// TVStatus reports the saved TV and whether it answers right now.
func (s *StudioBackend) TVStatus() (TVStatus, error) {
	var st TVStatus
	err := s.transact(func(b *bolt.Bucket) error {
		st.Address, st.Device = string(b.Get([]byte("tv-address"))), string(b.Get([]byte("tv-device")))
		return nil
	})
	if err != nil || st.Address == "" {
		return st, err
	}
	st.Paired = true
	st.Address, err = tvAddress(st.Address)
	if err != nil {
		return TVStatus{}, err
	}
	if res, e := tvStatusClient.Get("http://" + st.Address + "/luna/hello"); e == nil {
		var hello struct {
			App    string
			Device string
			Paired bool
		}
		json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&hello)
		res.Body.Close()
		st.Reachable = res.StatusCode == http.StatusOK && hello.App == "opennava" && hello.Device == st.Device && hello.Paired
	}
	return st, nil
}

// PairTV connects to the TV at address with the code shown on its screen.
func (s *StudioBackend) PairTV(address, code string) (TVStatus, error) {
	address, err := tvAddress(address)
	if err != nil {
		return TVStatus{}, err
	}
	code = strings.TrimSpace(code)
	if len(code) != 6 || strings.Trim(code, "0123456789") != "" {
		return TVStatus{}, errors.New("Der Code hat sechs Ziffern")
	}
	data, err := tvCall(address, "/luna/hello", nil)
	if err != nil {
		return TVStatus{}, err
	}
	var hello struct {
		App    string
		Device string
	}
	if json.Unmarshal(data, &hello) != nil || hello.App != "opennava" || len(hello.Device) != 32 {
		return TVStatus{}, errors.New("Unter dieser Adresse antwortet kein OpenNava-Fernseher")
	}
	var public string
	if err = s.transact(func(b *bolt.Bucket) error {
		key, e := s.signingKey(b)
		if e != nil {
			return e
		}
		public = base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey))
		return nil
	}); err != nil {
		return TVStatus{}, err
	}
	mac := hmac.New(sha256.New, []byte(code))
	fmt.Fprintf(mac, "opennava-pair|%s|%s", hello.Device, public)
	if _, err = tvCall(address, "/luna/pair", map[string]string{"pub": public, "proof": hex.EncodeToString(mac.Sum(nil))}); err != nil {
		return TVStatus{}, err
	}
	err = s.transact(func(b *bolt.Bucket) error {
		if e := b.Put([]byte("tv-address"), []byte(address)); e != nil {
			return e
		}
		if err := b.Delete([]byte("tv-sync-hash")); err != nil {
			return err
		}
		return b.Put([]byte("tv-device"), []byte(hello.Device))
	})
	return TVStatus{Paired: true, Address: address, Device: hello.Device, Reachable: true}, err
}

// UnpairTV forgets the TV on this computer. The TV keeps its layout.
func (s *StudioBackend) UnpairTV() error {
	return s.transact(func(b *bolt.Bucket) error {
		for _, k := range []string{"tv-address", "tv-device", "tv-sync-hash"} {
			if e := b.Delete([]byte(k)); e != nil {
				return e
			}
		}
		return nil
	})
}

func layoutHash(items []StudioItem, menu []StudioMenuEntry, pages []StudioPage, libraries []StudioLibrary) string {
	if len(pages) == 0 {
		pages = nil
	}
	if len(libraries) == 0 {
		libraries = nil
	}
	raw, _ := json.Marshal(tvLayout{Items: items, Menu: menu, Pages: pages, Libraries: libraries})
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// SyncFromTV reads what the TV shows. The local draft takes the TV's layout unless it has
// changes that were never sent (then Dirty is true; force adopts the TV anyway).
func (s *StudioBackend) SyncFromTV(force bool) (TVSync, error) {
	address, device, key, err := s.tvTarget()
	if err != nil {
		return TVSync{}, err
	}
	req, err := s.signed(device, key, map[string]any{})
	if err != nil {
		return TVSync{}, err
	}
	data, err := tvCall(address, "/luna/state", req)
	if err != nil {
		return TVSync{}, err
	}
	var state struct {
		Layout    *tvLayout
		Images    map[string]string
		Screens   map[string]string
		PhoneApps []string
	}
	if err = json.Unmarshal(data, &state); err != nil {
		return TVSync{}, errors.New("Antwort des Fernsehers unverständlich")
	}
	out := TVSync{Screens: state.Screens, PhoneApps: state.PhoneApps}
	err = s.transact(func(b *bolt.Bucket) error {
		if string(b.Get([]byte("tv-device"))) != device {
			return errors.New("TV-Verbindung hat sich geändert")
		}
		current, e := readDraft(b)
		if e != nil {
			return e
		}
		synced := string(b.Get([]byte("tv-sync-hash")))
		local := layoutHash(current.Items, current.Menu, current.Pages, current.Libraries)
		fresh := current.Revision == 0
		var items []StudioItem
		var menu []StudioMenuEntry
		var pages []StudioPage
		var libraries []StudioLibrary
		if state.Layout == nil {
			// The TV still shows its original start screen.
			items, menu, pages = defaultItems(), defaultMenu(), nil
			if len(state.PhoneApps) > 0 {
				// Apps pinned on the phone get a full row; the three tiles move to the row above
				// it, because the search field takes the middle of the bottom row.
				for i := range items {
					items[i].H = 156
				}
				items = append(items, StudioItem{ID: "myapps", Kind: "myapps", Label: "Meine Apps", X: 64, Y: 296, W: 1152, H: 156})
			}
		} else {
			items, menu, pages, libraries = withSearch(state.Layout.Items), state.Layout.Menu, state.Layout.Pages, state.Layout.Libraries
		}
		tv := layoutHash(items, menu, pages, libraries)
		out.Dirty = !fresh && local != synced && local != tv
		if out.Dirty && !force {
			out.Draft = current
			return nil
		}
		// Only import images referenced by the chosen layout. A TV response must
		// never replace a local picture under a different content hash.
		importImage := func(id string) error {
			if !logoHash.MatchString(id) || b.Get([]byte("image:"+id)) != nil {
				return nil
			}
			raw, err := base64.StdEncoding.DecodeString(state.Images[id])
			if err != nil || fmt.Sprintf("%x", sha256.Sum256(raw)) != id {
				return errors.New("TV-Bild ist unvollständig oder beschädigt")
			}
			if cfg, err := png.DecodeConfig(bytes.NewReader(raw)); err != nil || cfg.Width > 1920 || cfg.Height > 1920 {
				return errors.New("Ungültiges TV-Bild")
			}
			return b.Put([]byte("image:"+id), raw)
		}
		all := append([]StudioItem{}, items...)
		for _, p := range pages {
			all = append(all, p.Items...)
		}
		for _, v := range all {
			if e = importImage(v.Image); e != nil {
				return e
			}
			if e = importImage(v.Logo); e != nil {
				return e
			}
		}
		if e = searchRules(items, pages); e != nil {
			return e
		}
		if e = validItems(b, items); e != nil {
			return e
		}
		if e = validMenu(menu); e != nil {
			return e
		}
		if e = validPages(b, pages); e != nil {
			return e
		}
		if e = validLibraries(libraries); e != nil {
			return e
		}
		if local != tv || fresh {
			if current.Revision >= studioMaxRevision {
				return errors.New("Entwurfsrevision kann nicht weiter erhöht werden")
			}
			out.Draft = StudioDraft{studioVersion, current.Revision + 1, items, menu, pages, libraries}
			raw, e := json.Marshal(out.Draft)
			if e != nil {
				return e
			}
			if e = b.Put([]byte("draft"), raw); e != nil {
				return e
			}
			out.Adopted = true
		} else {
			out.Draft = current
		}
		out.Dirty = false
		return b.Put([]byte("tv-sync-hash"), []byte(tv))
	})
	return out, err
}

// PublishToTV sends the current draft, signed, to the paired TV. logos holds PNG renderings
// of the brand logos the draft uses (drawn by the editor); other pictures come from the store.
func (s *StudioBackend) PublishToTV(revision int, logos map[string]string) (StudioDraft, error) {
	address, device, key, err := s.tvTarget()
	if err != nil {
		return StudioDraft{}, err
	}
	var draft StudioDraft
	images := map[string]string{}
	err = s.transact(func(b *bolt.Bucket) error {
		var e error
		if draft, e = readDraft(b); e != nil {
			return e
		}
		if revision != draft.Revision {
			return errors.New("Der Entwurf wurde inzwischen geändert. Bitte vor dem Senden erneut prüfen.")
		}
		all := append([]StudioItem{}, draft.Items...)
		for _, p := range draft.Pages {
			all = append(all, p.Items...)
		}
		for _, v := range all {
			for _, id := range []string{v.Image, v.Logo} {
				if id == "" {
					continue
				}
				if raw := b.Get([]byte("image:" + id)); raw != nil {
					images[id] = base64.StdEncoding.EncodeToString(raw)
				} else if studioBrands[id] {
					png64, ok := logos[id]
					if !ok || len(png64) > 400000 {
						continue
					}
					raw, e := base64.StdEncoding.DecodeString(png64)
					if e != nil {
						continue
					}
					if cfg, e := png.DecodeConfig(bytes.NewReader(raw)); e != nil || cfg.Width > 1024 || cfg.Height > 1024 {
						continue
					}
					images[id] = png64
				}
			}
		}
		return nil
	})
	if err != nil {
		return draft, err
	}
	_, offset := time.Now().Zone()
	req, err := s.signed(device, key, map[string]any{
		"layout": tvLayout{Items: draft.Items, Menu: draft.Menu, Pages: draft.Pages, Libraries: draft.Libraries, UTCOffset: offset},
		"images": images,
	})
	if err != nil {
		return draft, err
	}
	if _, err = tvCall(address, "/luna/layout", req); err != nil {
		return draft, err
	}
	err = s.transact(func(b *bolt.Bucket) error {
		if string(b.Get([]byte("tv-device"))) != device {
			return errors.New("TV-Verbindung hat sich geändert")
		}
		return b.Put([]byte("tv-sync-hash"), []byte(layoutHash(draft.Items, draft.Menu, draft.Pages, draft.Libraries)))
	})
	return draft, err
}
