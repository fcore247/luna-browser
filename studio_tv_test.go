package main

import (
	"bufio"
	"os"
	"os/exec"
	"strings"
	"testing"

	bolt "go.etcd.io/bbolt"
)

func TestStudioTVAddressStaysOnHomeNetwork(t *testing.T) {
	for _, bad := range []string{"8.8.8.8", "example.org", "", "http://192.168.1.2", "10.0.0.5:", "10.0.0.5:0", "10.0.0.5:65536", "10.0.0.5:abc", "10.0.0.5:42@other.test"} {
		if _, err := tvAddress(bad); err == nil {
			t.Fatalf("%q accepted", bad)
		}
	}
	for _, good := range []string{"192.168.178.40", "10.0.0.5:38417", "127.0.0.1"} {
		if _, err := tvAddress(good); err != nil {
			t.Fatalf("%q: %v", good, err)
		}
	}
}

// Needs the Rust receiver: LUNA_RECEIVER=/path/to/target/debug/examples/luna_receiver
func TestStudioTVPairSyncPublishWithRustReceiver(t *testing.T) {
	bin := os.Getenv("LUNA_RECEIVER")
	if bin == "" {
		t.Skip("LUNA_RECEIVER not set")
	}
	cmd := exec.Command(bin, t.TempDir())
	out, _ := cmd.StdoutPipe()
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
	lines := bufio.NewScanner(out)
	lines.Scan()
	code := strings.TrimPrefix(lines.Text(), "code ")
	lines.Scan()
	go func() {
		for lines.Scan() {
		}
	}()
	s := &StudioBackend{t.TempDir()}
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	if _, err := s.PairTV("127.0.0.1", wrong); err == nil {
		t.Fatal("wrong code paired")
	}
	st, err := s.PairTV("127.0.0.1", code)
	if err != nil || !st.Paired {
		t.Fatal(st, err)
	}
	if st, err = s.TVStatus(); err != nil || !st.Reachable {
		t.Fatal(st, err)
	}
	// A fresh TV shows the original start screen.
	sync, err := s.SyncFromTV(false)
	if err != nil || len(sync.Draft.Items) != 5 || sync.Draft.Items[3].Kind != "search" || sync.Draft.Items[4].Kind != "myapps" || sync.Dirty || sync.Screens["home"] == "" || len(sync.PhoneApps) != 1 {
		t.Fatalf("%+v %v", sync, err)
	}
	items := append(sync.Draft.Items, StudioItem{ID: "nf", Kind: "app", Label: "Netflix", X: 64, Y: 470, W: 190, H: 110, Logo: "netflix", Action: "app", Target: "netflix"})
	pages := []StudioPage{{ID: "p-kids", Title: "Kinder", Items: []StudioItem{{ID: "hint", Kind: "text", Label: "Hallo", X: 64, Y: 470, W: 300, H: 80}}}}
	if _, err = s.SaveDocument(sync.Draft.Revision, items, sync.Draft.Menu, pages); err != nil {
		t.Fatal(err)
	}
	// Unsent local changes are not overwritten by the TV.
	if sync, err = s.SyncFromTV(false); err != nil || !sync.Dirty || len(sync.Draft.Items) != 6 {
		t.Fatalf("%+v %v", sync, err)
	}
	if _, err = s.PublishToTV(sync.Draft.Revision, map[string]string{}); err != nil {
		t.Fatal(err)
	}
	if sync, err = s.SyncFromTV(false); err != nil || sync.Dirty || len(sync.Draft.Items) != 6 || len(sync.Draft.Pages) != 1 || sync.Draft.Pages[0].Title != "Kinder" {
		t.Fatalf("%+v %v", sync, err)
	}
	// Another Luna that only knows the address cannot send layouts.
	other := &StudioBackend{t.TempDir()}
	other.transact(func(b *bolt.Bucket) error {
		var address, device []byte
		s.transact(func(own *bolt.Bucket) error {
			address = append([]byte{}, own.Get([]byte("tv-address"))...)
			device = append([]byte{}, own.Get([]byte("tv-device"))...)
			return nil
		})
		b.Put([]byte("tv-address"), address)
		return b.Put([]byte("tv-device"), device)
	})
	if _, err = other.PublishToTV(0, nil); err == nil || !strings.Contains(err.Error(), "kennt diesen Luna-Browser nicht") {
		t.Fatalf("forged publish: %v", err)
	}
	if _, err = other.SyncFromTV(true); err == nil {
		t.Fatal("stranger could read the TV state")
	}
}
