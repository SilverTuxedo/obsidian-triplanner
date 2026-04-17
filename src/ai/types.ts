export type AiProviderId = "gemini";

export interface AiNoteRequest {
    noteTitle: string;
    noteContent: string;
    supportedTags: string[];
}

export interface AiNoteResult {
    summary: string;
    enrichedContent: string;
    tag: string;
}

export interface AiOrganizeRequest {
    noteTitle: string;
    selectedText: string;
}

export interface AiOrganizeResult {
    organizedText: string;
}

export interface AiProvider {
    enrichNote(request: AiNoteRequest): Promise<AiNoteResult>;
    organizeText(request: AiOrganizeRequest): Promise<AiOrganizeResult>;
}
