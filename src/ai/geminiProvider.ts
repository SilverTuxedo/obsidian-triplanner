import {requestUrl} from "obsidian";
import {AiNoteRequest, AiNoteResult, AiOrganizeRequest, AiOrganizeResult, AiProvider} from "./types";

interface GeminiGenerateContentResponse {
    candidates?: Array<{
        content?: {
            parts?: Array<{ text?: string }>;
        };
    }>;
}

export class GeminiProvider implements AiProvider {
    private readonly apiKey: string;
    private readonly model: string;

    constructor(apiKey: string, model: string) {
        this.apiKey = apiKey;
        this.model = model;
    }

    async enrichNote(request: AiNoteRequest): Promise<AiNoteResult> {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const supportedTagsText = request.supportedTags.length > 0
            ? request.supportedTags.join(", ")
            : "(no tags configured)";
        const noteContent = request.noteContent.trim() || "(blank note)";

        const systemInstruction = [
            "You are an assistant for an Obsidian trip-planning note.",
            "Return strict JSON with keys: summary, enrichedContent, tag.",
            "If the note is blank, create concise starter content.",
            "If the note has content, improve and rephrase it while preserving intent and facts.",
            "Keep summary short (1-2 sentences) and plain text only.",
            "Set enrichedContent to 3-5 markdown bullet points.",
            "Each bullet must be short, direct, and action-oriented.",
            "Do not include headings, labels, numbering, or markdown code fences.",
            "Use only tags from the supported tags list.",
            "Choose exactly one most appropriate tag and return it as tag.",
            "Do not include markdown code fences in JSON output.",
        ].join(" ");

        const userPrompt = [
            `Note title: ${request.noteTitle}`,
            "",
            "Current note content (map blocks removed):",
            noteContent,
            "",
            "Supported tags (choose from this list only):",
            supportedTagsText,
        ].join("\n");

        const response = await requestUrl({
            url: endpoint,
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: systemInstruction }],
                },
                contents: [
                    {
                        role: "user",
                        parts: [{ text: userPrompt }],
                    },
                ],
                generationConfig: {
                    temperature: 0.2,
                    responseMimeType: "application/json",
                },
            }),
        });

        const parsed = this.parseResponse(response.json as GeminiGenerateContentResponse);
        return this.normalizeResult(parsed, request.supportedTags);
    }

    async organizeText(request: AiOrganizeRequest): Promise<AiOrganizeResult> {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const selectedText = request.selectedText.trim();

        const systemInstruction = [
            "You organize text inside an Obsidian note.",
            "Return strict JSON with key: organizedText.",
            "Restructure only the provided text.",
            "Do not add external facts or places not present in the input.",
            "Keep meaning intact while improving clarity and structure.",
            "Use concise markdown sections and bullet points when useful.",
            "Keep writing direct and brief.",
            "Do not include markdown code fences in JSON output.",
        ].join(" ");

        const userPrompt = [
            `Note title: ${request.noteTitle}`,
            "",
            "Text to organize:",
            selectedText || "(empty text)",
        ].join("\n");

        const response = await requestUrl({
            url: endpoint,
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: systemInstruction }],
                },
                contents: [
                    {
                        role: "user",
                        parts: [{ text: userPrompt }],
                    },
                ],
                generationConfig: {
                    temperature: 0.2,
                    responseMimeType: "application/json",
                },
            }),
        });

        const parsed = this.parseResponse(response.json as GeminiGenerateContentResponse);
        if (!this.isObject(parsed)) {
            throw new Error("Gemini result is not a JSON object.");
        }

        const organizedText = typeof parsed.organizedText === "string"
            ? parsed.organizedText.trim()
            : "";
        if (!organizedText) {
            throw new Error("Gemini returned empty organized text.");
        }

        return { organizedText };
    }

    private parseResponse(response: GeminiGenerateContentResponse): unknown {
        const text = response.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text) {
            throw new Error("Gemini returned an empty response.");
        }

        const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        try {
            return JSON.parse(cleaned);
        } catch {
            throw new Error("Gemini returned invalid JSON.");
        }
    }

    private normalizeResult(result: unknown, supportedTags: string[]): AiNoteResult {
        if (!this.isObject(result)) {
            throw new Error("Gemini result is not a JSON object.");
        }

        const summary = typeof result.summary === "string" ? result.summary.trim() : "";
        const rawEnrichedContent = typeof result.enrichedContent === "string" ? result.enrichedContent.trim() : "";
        const rawTag = typeof result.tag === "string"
            ? result.tag
            : Array.isArray(result.tags) && typeof result.tags[0] === "string"
                ? result.tags[0]
                : "";

        const tagMap = new Map<string, string>();
        for (const tag of supportedTags) {
            tagMap.set(tag.toLowerCase(), tag);
        }

        const normalizedTag = tagMap.get(rawTag.replace(/^#/, "").trim().toLowerCase()) ?? "";
        const enrichedContent = this.normalizeBullets(rawEnrichedContent || summary);

        return {
            summary,
            enrichedContent,
            tag: normalizedTag,
        };
    }

    private isObject(value: unknown): value is Record<string, unknown> {
        return typeof value === "object" && value !== null;
    }

    private normalizeBullets(input: string): string {
        const existingBullets = input
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => /^[-*]\s+/.test(line))
            .map((line) => line.replace(/^[-*]\s+/, "").trim())
            .filter((line) => line.length > 0);
        if (existingBullets.length > 0) {
            return existingBullets.slice(0, 5).map((line) => `- ${line}`).join("\n");
        }

        const sentenceParts = input
            .split(/[.!?]\s+|\n+/)
            .map((part) => part.trim())
            .filter((part) => part.length > 0);
        const clauseParts = input
            .split(/[;,]\s+/)
            .map((part) => part.trim())
            .filter((part) => part.length > 0);

        const merged = Array.from(new Set([...sentenceParts, ...clauseParts]));
        const selected = merged.slice(0, 5);
        for (const part of merged) {
            if (selected.length >= 3) {
                break;
            }
            if (!selected.includes(part)) {
                selected.push(part);
            }
        }

        if (selected.length === 0) {
            return "- Add core trip details";
        }

        return selected.map((line) => `- ${line}`).join("\n");
    }
}
