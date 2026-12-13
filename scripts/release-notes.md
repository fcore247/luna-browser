# Luna Browser 1.4.0

## Deutsch

- **OpenNava Studio** öffnet sich direkt im Luna-Tab. Gib `luna:studio` oder `tele open` in die Adressleiste ein. NavaSettings zeigt beim Laden den Verbindungsstatus an.
- **Dein TV-Startbildschirm** lässt sich in der Vorschau bearbeiten. Verschiebe Kacheln, ändere ihre Größe und ergänze Bilder, Widgets, eigene Seiten oder Mediatheken. Mit **Auf TV übernehmen** sendest du das Layout an den gekoppelten Fernseher.
- **Verbindung und Entwürfe** bleiben unter deiner Kontrolle. Verbinde einen kompatiblen OpenNava-Fernseher im selben Heimnetz mit seiner IP-Adresse und dem sechsstelligen Code. Lokale Änderungen bleiben bei einem Konflikt erhalten, bis du das TV-Layout ausdrücklich auswählst. MCP-Schreibzugriff auf den Entwurf ist standardmäßig ausgeschaltet.

Für den Layout-Editor muss die OpenNava-Version auf dem Fernseher die Luna-Kopplung unterstützen. Erneutes Koppeln kann das bisherige TV-Layout zurücksetzen. Dieses Update installiert ausschließlich Luna Browser.

## English

- **OpenNava Studio** opens in a Luna tab. Type `luna:studio` or `tele open` in the address bar. NavaSettings shows the connection status while loading.
- **Edit your TV home screen** in the preview. Move and resize tiles, add images and widgets, and create pages or media libraries. Select **Auf TV übernehmen** to send the layout to your paired TV.
- **Pairing and drafts** stay under your control. Connect a compatible OpenNava TV on your home network using its IP address and six-digit code. If layouts conflict, Luna keeps your local changes until you explicitly choose the TV layout. MCP write access to the draft is off by default.

The editor currently uses German labels and requires a version of OpenNava that supports Luna pairing. Pairing again may reset the existing TV layout. This update installs Luna Browser only.

## Installation und Updates / Installation and updates

**macOS** · Apple Silicon, macOS 13 oder neuer. Bereits installierte Versionen erhalten das signierte Update über Sparkle. Für eine Neuinstallation den folgenden Befehl im Terminal ausführen, Luna im Finder nach **Programme** ziehen und das Terminal geöffnet lassen, bis die Installation abgeschlossen ist.

**macOS** · Apple Silicon, macOS 13 or later. Existing installations receive the signed update through Sparkle. For a new installation, run the command below in Terminal, drag Luna into **Applications** in Finder, and keep Terminal open until installation completes.

```sh
( installer=$(mktemp) && trap 'rm -f "$installer"' EXIT && curl --fail --location --proto '=https' --proto-redir '=https' https://raw.githubusercontent.com/fcore247/luna-browser/main/docs/install.sh -o "$installer" && /bin/bash "$installer" )
```

**Windows x64 bleibt experimentell.** Für eine Neuinstallation das ZIP vollständig in einen eigenen Ordner entpacken und `Luna Browser.exe` starten. Der Unterordner `native` muss daneben liegen. Bestehende Installationen prüfen die signierten Update-Metadaten. [Windows-ZIP herunterladen](https://github.com/fcore247/luna-browser/releases/download/v1.4.0/Luna-Browser-1.4.0-windows-amd64.zip)

**Windows x64 remains experimental.** For a new installation, extract the entire ZIP into its own folder and open `Luna Browser.exe`. Keep the `native` subfolder beside it. Existing installations verify the signed update metadata. [Download the Windows ZIP](https://github.com/fcore247/luna-browser/releases/download/v1.4.0/Luna-Browser-1.4.0-windows-amd64.zip)
