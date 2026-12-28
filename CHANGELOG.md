# Changelog

## 0.99.21 · 2026-12-28

Changes since the 0.99.12 source package.

### 🎧 Preview before importing

- Drop a project into the editor to audition individual tracks, patterns or scenes. Keep the current project open while you listen.
- Match missing samples by filename. Insert selected tracks at the start of the song or at the playhead, preserving beats or elapsed time. Undo the transfer in one step.
- Open a ZIP with one FLP, ALS or FLM project and its samples. Only include audio you have permission to share.

### 🎹 Instruments and project exchange

- Open FLM projects with layered instruments, drum patterns and automation for selected controls. The new synth voices also work in project previews and WAV renders. Sample maps require matching audio files.
- Import and export MIDI files (SMF 0 and 1) and DAWproject arrangements with embedded WAV files.
- Import supported arrangements, MIDI clips and groups from ALS files. Experimental ALS export supports versions 11 and 12, with optional audio packaging for version 12.
- Export FLP or FLP with audio in beta. Render a stereo mix or a ZIP of individual WAV files by channel or mixer insert.

**Compatibility.** Keep an editable Meat Loops project as your master copy. Third-party plug-in states, some automation and complex routing may be lost during conversion. FLM import is partial. FLM export is unavailable.

### 📦 Installation and maintenance

- Updated Starlette to 1.11.2, the Python Alpine image to Python 3.15.3 and the HTTPX2 test dependency to 2.18.3. Local installs still support Python 3.11 and later.
- Updated the Alpine package requirements for BusyBox, its shell and ssl_client to 1.38.0-r13 or later. The SQLite runtime minimum remains 3.54.1-r1.
- Included the project preview and exchange modules in the Git and Docker file lists. Added release tests for conversion, stems, preview and mobile instruments.

### 🔄 Updating an existing installation

Save your open projects and back up your library first. Stop the local Python server with Ctrl+C. Extract the new release and copy its contents over the existing installation, keeping your data and configuration. Run the [quick start](README.md) command again. The launcher installs the locked Python packages when the requirements change.

For Docker Compose, keep the same project name, directory and **studio-data** volume. Run both commands from the updated directory.

```sh
docker compose build --pull --no-cache studio
docker compose up -d --wait --wait-timeout 90 studio
```

Check the [running version](http://127.0.0.1:8765/app-version.json). For a rollback restore the previous source release and rebuild in the same directory. Avoid `docker compose down -v` as it removes the library volume.
