import {App, PluginSettingTab, Setting} from "obsidian";
import MyPlugin from "./main";

export type AiProvider = "gemini";

export interface VacationMapSettings {
  googleApiKey: string;
  useGooglePlacesApi: boolean;
  defaultMapZoom: number;
  embedHeight: number;
  aiEnabled: boolean;
  aiProvider: AiProvider;
  aiApiKey: string;
  aiModel: string;
  aiTagsFilePath: string;
}

export const DEFAULT_SETTINGS: VacationMapSettings = {
  googleApiKey: "",
  useGooglePlacesApi: false,
  defaultMapZoom: 10,
  embedHeight: 300,
  aiEnabled: false,
  aiProvider: "gemini",
  aiApiKey: "",
  aiModel: "gemini-2.0-flash",
  aiTagsFilePath: "control/PlaceTags",
};

export class VacationMapSettingTab extends PluginSettingTab {
	plugin: MyPlugin;

	constructor(app: App, plugin: MyPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const {containerEl} = this;

		containerEl.empty();

        new Setting(containerEl)
            .setName('Google Geocoding API key')
            .setDesc('Get one at console.cloud.google.com — enable Geocoding API (or Places API if enabled below)')
            .addText(text => text
                .setPlaceholder('AIza...')
                .setValue(this.plugin.settings.googleApiKey)
                .onChange(async (value) => {
                    this.plugin.settings.googleApiKey = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName("Use Google Places API")
            .setDesc("When enabled, location lookup uses Places API instead of Geocoding API.")
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.useGooglePlacesApi)
                .onChange(async (value) => {
                    this.plugin.settings.useGooglePlacesApi = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Default map zoom')
            .setDesc('1 = world, 10 = city, 15 = street. Default: 10')
            .addSlider(slider => slider
                .setLimits(1, 18, 1)
                .setValue(this.plugin.settings.defaultMapZoom)
                .setDynamicTooltip()
                .onChange(async (value) => {
                    this.plugin.settings.defaultMapZoom = value;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName('Embed height (px)')
            .setDesc('Height of the embedded map in pixels. Default: 300')
            .addText(text => text
                .setPlaceholder('300')
                .setValue(String(this.plugin.settings.embedHeight))
                .onChange(async (value) => {
                    const num = parseInt(value);
                    if (!isNaN(num) && num > 0) {
                        this.plugin.settings.embedHeight = num;
                        await this.plugin.saveSettings();
                    }
                }));

        containerEl.createEl("h3", { text: "AI assistance" });

        new Setting(containerEl)
            .setName("Enable AI assistance")
            .setDesc("Allow commands that summarize and enrich notes with AI.")
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.aiEnabled)
                .onChange(async (value) => {
                    this.plugin.settings.aiEnabled = value;
                    await this.plugin.saveSettings();
                    this.display();
                }));

        new Setting(containerEl)
            .setName("AI provider")
            .setDesc("Provider used for AI assistance. More providers can be added later.")
            .addDropdown(dropdown => dropdown
                .addOption("gemini", "Gemini")
                .setValue(this.plugin.settings.aiProvider)
                .onChange(async (value) => {
                    this.plugin.settings.aiProvider = value as AiProvider;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName("Gemini API key")
            .setDesc("Used for note summary and enrichment.")
            .addText(text => text
                .setPlaceholder("AIza...")
                .setValue(this.plugin.settings.aiApiKey)
                .onChange(async (value) => {
                    this.plugin.settings.aiApiKey = value.trim();
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName("Gemini model")
            .setDesc("Model ID used for requests.")
            .addText(text => text
                .setPlaceholder("gemini-2.0-flash")
                .setValue(this.plugin.settings.aiModel)
                .onChange(async (value) => {
                    this.plugin.settings.aiModel = value.trim() || DEFAULT_SETTINGS.aiModel;
                    await this.plugin.saveSettings();
                }));

        new Setting(containerEl)
            .setName("Supported tags file path")
            .setDesc("Vault path to note with one allowed tag per line (without #).")
            .addText(text => text
                .setPlaceholder("control/PlaceTags")
                .setValue(this.plugin.settings.aiTagsFilePath)
                .onChange(async (value) => {
                    this.plugin.settings.aiTagsFilePath = value.trim() || DEFAULT_SETTINGS.aiTagsFilePath;
                    await this.plugin.saveSettings();
                }));
	}
}
