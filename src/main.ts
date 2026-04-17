import {App, Editor, MarkdownFileInfo, MarkdownView, Notice, Plugin, requestUrl, TFile} from 'obsidian';
import {DEFAULT_SETTINGS, VacationMapSettings, VacationMapSettingTab} from "./settings";
import {buildAiBody, createAiProvider, loadSupportedTags, stripFrontmatter, stripMapviewCodeBlocks} from "./ai/assistant";

export default class VacationMapPlugin extends Plugin {
    settings: VacationMapSettings;

    async onload() {
        await this.loadSettings();

        this.addRibbonIcon('map-pin', 'Insert location map', () => {
            const view = this.app.workspace.getActiveViewOfType(MarkdownView);
            if (view) this.insertMap(view.editor, view);
        });

        this.addCommand({
            id: 'insert-location-map',
            name: 'Insert map for this location',
            editorCallback: (editor: Editor, view: MarkdownView | MarkdownFileInfo) => {
                this.insertMap(editor, view);
            },
        });

        this.addCommand({
            id: "ai-enrich-note",
            name: "AI summarize and tag note",
            editorCallback: async (editor: Editor, view: MarkdownView | MarkdownFileInfo) => {
                await this.enrichNoteWithAi(editor, view);
            },
        });

        this.addCommand({
            id: "build-note-using-ai",
            name: "build note using AI",
            editorCallback: async (editor: Editor, view: MarkdownView | MarkdownFileInfo) => {
                await this.insertMap(editor, view);
                await this.enrichNoteWithAi(editor, view);
            },
        });

        this.addCommand({
            id: "ai-organize-note-section",
            name: "AI organize note section",
            editorCallback: async (editor: Editor, view: MarkdownView | MarkdownFileInfo) => {
                await this.organizeNoteSectionWithAi(editor, view);
            },
        });

        this.addCommand({
            id: "export-locations-to-google-my-maps",
            name: "Export all locations to Google My Maps CSV",
            callback: async () => {
                await this.exportLocationsToMyMapsCsv();
            },
        });

        this.addSettingTab(new VacationMapSettingTab(this.app, this));
    }

    onunload() {}

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<VacationMapSettings>);
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    async insertMap(editor: Editor, view: MarkdownView | MarkdownFileInfo) {
        if (!this.settings.googleApiKey) {
            new Notice('⚠️ Please set your Google Geocoding API key in plugin settings.');
            return;
        }

        const locationName = view.file?.basename;
        if (!locationName) {
            new Notice('Could not read note title.');
            return;
        }

        new Notice(`🔍 Geocoding "${locationName}"...`);

        let lat: number, lng: number;
        try {
            ({ lat, lng } = await this.geocode(locationName));
        } catch (e) {
            const error = e as { message?: string };
            new Notice(`❌ Geocoding failed: ${error.message}`);
            return;
        }

        // Insert mapview embed block at cursor
        const mapBlock = this.buildMapBlock(lat, lng);
        editor.replaceSelection(mapBlock);
        await this.persistEditorChanges(view, editor);

        // Write coordinates into frontmatter
        await this.app.fileManager.processFrontMatter(view.file!, (fm) => {
            fm['location'] = [lat, lng];
        });

        new Notice(`✅ Map inserted for "${locationName}"`);
    }

    async enrichNoteWithAi(editor: Editor, view: MarkdownView | MarkdownFileInfo) {
        if (!this.settings.aiEnabled) {
            new Notice("⚠️ Enable AI assistance in plugin settings first.");
            return;
        }

        if (!view.file) {
            new Notice("Could not find the active file.");
            return;
        }

        const aiProvider = createAiProvider(this.settings);
        if (!aiProvider) {
            new Notice("⚠️ Configure AI provider and API key in plugin settings.");
            return;
        }

        const supportedTags = await loadSupportedTags(this.app, this.settings.aiTagsFilePath);
        if (supportedTags.length === 0) {
            new Notice(`⚠️ No tags found in "${this.settings.aiTagsFilePath}".`);
            return;
        }

        const fullContent = editor.getValue();
        const contentWithoutFrontmatter = stripFrontmatter(fullContent);
        const contentForModel = stripMapviewCodeBlocks(contentWithoutFrontmatter);

        new Notice("🔍 Generating AI summary and tags...");

        let aiResult: { summary: string; enrichedContent: string; tag: string };
        try {
            aiResult = await aiProvider.enrichNote({
                noteTitle: view.file.basename,
                noteContent: contentForModel,
                supportedTags,
            });
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            new Notice(`❌ AI request failed: ${message}`);
            return;
        }

        const insertText = buildAiBody(aiResult);
        this.insertAtCursorWithoutReplacing(editor, insertText);
        await this.persistEditorChanges(view, editor);

        await this.app.fileManager.processFrontMatter(view.file, (fm) => {
            if (aiResult.tag) {
                fm["tags"] = [aiResult.tag];
            }
        });

        new Notice("✅ AI summary and tags updated.");
    }

    async organizeNoteSectionWithAi(editor: Editor, view: MarkdownView | MarkdownFileInfo): Promise<void> {
        if (!this.settings.aiEnabled) {
            new Notice("⚠️ Enable AI assistance in plugin settings first.");
            return;
        }

        const aiProvider = createAiProvider(this.settings);
        if (!aiProvider) {
            new Notice("⚠️ Configure AI provider and API key in plugin settings.");
            return;
        }

        const target = this.getOrganizeTarget(editor);
        if (!target) {
            new Notice("⚠️ Select text, or add a mapview block with text after it.");
            return;
        }

        new Notice("🔍 Organizing text with AI...");

        let organizedText: string;
        try {
            const result = await aiProvider.organizeText({
                noteTitle: view.file?.basename ?? "Untitled",
                selectedText: target.text,
            });
            organizedText = result.organizedText.trim();
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            new Notice(`❌ AI request failed: ${message}`);
            return;
        }

        if (!organizedText) {
            new Notice("⚠️ AI returned empty text.");
            return;
        }

        editor.replaceRange(`${organizedText}\n`, target.from, target.to);
        await this.persistEditorChanges(view, editor);
        new Notice("✅ Selected section organized.");
    }

    async exportLocationsToMyMapsCsv(): Promise<void> {
        const markdownFiles = this.app.vault.getMarkdownFiles();
        const rows: string[][] = [];

        for (const file of markdownFiles) {
            const coordinates = this.getLocationFromFrontmatter(file);
            if (!coordinates) {
                continue;
            }

            const [lat, lng] = coordinates;
            const rawContent = await this.app.vault.cachedRead(file);
            const bodyContent = stripMapviewCodeBlocks(stripFrontmatter(rawContent));
            const noteText = toExportNoteText(bodyContent);
            rows.push([
                file.basename,
                lat.toString(),
                lng.toString(),
                `POINT (${lng} ${lat})`,
                noteText,
                file.path,
            ]);
        }

        if (rows.length === 0) {
            new Notice("⚠️ No notes with valid frontmatter location found.");
            return;
        }

        if (rows.length > 2000) {
            rows.splice(2000);
            new Notice("⚠️ More than 2,000 rows found. Export trimmed to first 2,000 rows for Google My Maps.");
        }

        const header = ["Name", "Latitude", "Longitude", "WKT", "NoteText", "SourcePath"];
        const csv = [header, ...rows].map(toCsvLine).join("\n");
        const outputPath = "control/exports/triplanner-locations-mymaps.csv";

        await this.ensureFolderExists("control");
        await this.ensureFolderExists("control/exports");
        await this.upsertTextFile(outputPath, `${csv}\n`);

        new Notice(`✅ Exported ${rows.length} locations to ${outputPath}`);
    }

    async geocode(locationName: string): Promise<{ lat: number; lng: number }> {
        if (this.settings.useGooglePlacesApi) {
            return this.geocodeWithPlacesApi(locationName);
        }

        return this.geocodeWithGeocodingApi(locationName);
    }

    async geocodeWithGeocodingApi(locationName: string): Promise<{ lat: number; lng: number }> {
        const url =
            `https://maps.googleapis.com/maps/api/geocode/json` +
            `?address=${encodeURIComponent(locationName)}` +
            `&key=${this.settings.googleApiKey}`;

        const res = await requestUrl({ url });

        if (res.json.status !== 'OK') {
            throw new Error(res.json.status); // e.g. ZERO_RESULTS, REQUEST_DENIED
        }

        const location = res.json.results[0].geometry.location;
        return { lat: location.lat, lng: location.lng };
    }

    async geocodeWithPlacesApi(locationName: string): Promise<{ lat: number; lng: number }> {
        const url =
            `https://maps.googleapis.com/maps/api/place/findplacefromtext/json` +
            `?input=${encodeURIComponent(locationName)}` +
            `&inputtype=textquery` +
            `&fields=geometry` +
            `&key=${this.settings.googleApiKey}`;

        const res = await requestUrl({ url });

        if (res.json.status !== "OK") {
            throw new Error(res.json.status); // e.g. ZERO_RESULTS, REQUEST_DENIED
        }

        const location = res.json.candidates?.[0]?.geometry?.location;
        if (!location || typeof location.lat !== "number" || typeof location.lng !== "number") {
            throw new Error("NO_GEOMETRY");
        }

        return { lat: location.lat, lng: location.lng };
    }

    buildMapBlock(lat: number, lng: number): string {
        const config = {
            name: 'Default',
            mapZoom: this.settings.defaultMapZoom,
            centerLat: lat,
            centerLng: lng,
            query: '',
            chosenMapSource: 0,
            autoFit: false,
            lock: false,
            showLinks: false,
            linkColor: 'red',
            markerLabels: 'off',
            embeddedHeight: this.settings.embedHeight,
        };

        return ['```mapview', JSON.stringify(config), '```', '', ''].join('\n');
    }

    async persistEditorChanges(view: MarkdownView | MarkdownFileInfo, editor: Editor): Promise<void> {
        if ('save' in view && typeof view.save === 'function') {
            await view.save();
            return;
        }

        if (view.file) {
            await this.app.vault.modify(view.file, editor.getValue());
        }
    }

    insertAtCursorWithoutReplacing(editor: Editor, text: string): void {
        const cursor = editor.getCursor("from");
        editor.replaceRange(text, cursor);
    }

    getOrganizeTarget(editor: Editor): { from: { line: number; ch: number }; to: { line: number; ch: number }; text: string } | null {
        const selectedText = editor.getSelection();
        if (selectedText.trim()) {
            return {
                from: editor.getCursor("from"),
                to: editor.getCursor("to"),
                text: selectedText,
            };
        }

        const fullText = editor.getValue();
        const range = findTextAfterLastMapview(fullText);
        if (!range) {
            return null;
        }

        const toPos = editor.offsetToPos(range.to);
        const fromPos = editor.offsetToPos(range.from);
        const text = fullText.slice(range.from, range.to);
        if (!text.trim()) {
            return null;
        }

        return {
            from: fromPos,
            to: toPos,
            text,
        };
    }

    getLocationFromFrontmatter(file: TFile): [number, number] | null {
        const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
        const location = frontmatter?.["location"];

        if (Array.isArray(location) && location.length >= 2) {
            const lat = Number(location[0]);
            const lng = Number(location[1]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                return [lat, lng];
            }
        }

        if (typeof location === "string") {
            const match = location.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
            if (!match) {
                return null;
            }

            const lat = Number(match[1]);
            const lng = Number(match[2]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                return [lat, lng];
            }
        }

        return null;
    }

    async ensureFolderExists(path: string): Promise<void> {
        const existing = this.app.vault.getAbstractFileByPath(path);
        if (!existing) {
            await this.app.vault.createFolder(path);
        }
    }

    async upsertTextFile(path: string, content: string): Promise<void> {
        const existing = this.app.vault.getAbstractFileByPath(path);
        if (existing instanceof TFile) {
            await this.app.vault.modify(existing, content);
            return;
        }

        await this.app.vault.create(path, content);
    }
}

function toCsvLine(columns: string[]): string {
    return columns.map((value) => `"${value.replace(/"/g, "\"\"")}"`).join(",");
}

function toExportNoteText(content: string): string {
    const singleLine = content.replace(/\s+/g, " ").trim();
    if (!singleLine) {
        return "";
    }

    const maxLength = 280;
    if (singleLine.length <= maxLength) {
        return singleLine;
    }

    return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`;
}

function findTextAfterLastMapview(content: string): { from: number; to: number } | null {
    const regex = /```mapview[\s\S]*?```/gi;
    let lastMatch: RegExpExecArray | null = null;
    let match: RegExpExecArray | null;
    do {
        match = regex.exec(content);
        if (match) {
            lastMatch = match;
        }
    } while (match);

    if (!lastMatch) {
        return null;
    }

    let from = lastMatch.index + lastMatch[0].length;
    while (from < content.length && /\s/.test(content.charAt(from))) {
        from += 1;
    }

    return { from, to: content.length };
}
