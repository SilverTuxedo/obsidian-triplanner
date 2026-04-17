import {App, TFile} from "obsidian";
import {VacationMapSettings} from "../settings";
import {GeminiProvider} from "./geminiProvider";
import {AiNoteResult, AiProvider} from "./types";

export function createAiProvider(settings: VacationMapSettings): AiProvider | null {
    if (settings.aiProvider === "gemini") {
        if (!settings.aiApiKey) {
            return null;
        }
        return new GeminiProvider(settings.aiApiKey, settings.aiModel);
    }

    return null;
}

export function stripFrontmatter(content: string): string {
    if (!content.startsWith("---\n")) {
        return content;
    }

    const end = content.indexOf("\n---", 4);
    if (end === -1) {
        return content;
    }

    const nextLineBreak = content.indexOf("\n", end + 4);
    if (nextLineBreak === -1) {
        return "";
    }

    return content.slice(nextLineBreak + 1);
}

export function stripMapviewCodeBlocks(content: string): string {
    return content.replace(/```mapview[\s\S]*?```/gi, "").trim();
}

export function buildAiBody(result: AiNoteResult): string {
    const summary = result.summary.trim();
    const bullets = result.enrichedContent.trim();

    if (summary && bullets) {
        return `${summary}\n\n${bullets}\n`;
    }

    if (bullets) {
        return `${bullets}\n`;
    }

    if (summary) {
        return `${summary}\n\n- Add trip highlights\n`;
    }

    return "Trip overview\n\n- Add trip highlights\n";
}

export async function loadSupportedTags(app: App, tagsFilePath: string): Promise<string[]> {
    const abstractFile = resolveTagsFile(app, tagsFilePath);
    if (!(abstractFile instanceof TFile)) {
        return [];
    }

    const raw = await app.vault.cachedRead(abstractFile);
    return raw
        .split("\n")
        .map((line) => line.trim())
        .map((line) => line.replace(/^#/, "").trim())
        .filter((line) => line.length > 0);
}

function resolveTagsFile(app: App, tagsFilePath: string) {
    const directMatch = app.vault.getAbstractFileByPath(tagsFilePath);
    if (directMatch) {
        return directMatch;
    }

    if (!hasKnownExtension(tagsFilePath)) {
        return app.vault.getAbstractFileByPath(`${tagsFilePath}.md`);
    }

    return null;
}

function hasKnownExtension(path: string): boolean {
    const lastSegment = path.split("/").pop() ?? path;
    return lastSegment.includes(".");
}
