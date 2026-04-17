# Triplanner

Simple, work-in-progress, Obsidian plugin for helping me plan trips using the Map View plugin.

## Commands

- `Insert map for this location`
- `AI summarize and tag note`
- `build note using AI`
- `AI organize note section`
- `Export all locations to Google My Maps CSV`

## Setup

- Set `Google Geocoding API key` in plugin settings.
- (Optional AI) Enable AI, set Gemini API key/model, and keep tags in `control/PlaceTags.md` (one tag per line, no `#`).

## Export output

- CSV path: `control/exports/triplanner-locations-mymaps.csv`
- Columns: `Name, Latitude, Longitude, WKT, NoteText, SourcePath`

## Dev

```bash
npm install
npm run dev
```
