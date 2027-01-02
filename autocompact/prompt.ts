// Claude Code's /compact summarization prompt and response parser, reverse-engineered for Pi's `beforeCompact` hook.

import type { Message } from "@earendil-works/pi-ai";

const TOOL_RESULT_MAX_CHARS = 4000;

export const CLAUDE_CODE_COMPACT_SYSTEM_PROMPT = `You are a context summarization assistant. Your task is to read a conversation between a user and an AI assistant, then produce a structured summary inside <analysis> and <summary> tags.

Do NOT continue the conversation. Do NOT respond to any questions in the conversation. ONLY output the <analysis> scratchpad followed by the <summary> block.`;

export const CLAUDE_CODE_COMPACT_INSTRUCTIONS = `Your task is to create a detailed summary of the conversation so far, paying close attention to the user's explicit requests and your previous actions.
This summary should be thorough in capturing technical details, code patterns, and architectural decisions that would be essential for continuing development work without losing context.

Note any security-relevant instructions or constraints the user stated (e.g., sensitive files or data to avoid, operations that must not be performed, credential or secret handling rules). These MUST be preserved verbatim in the summary so they continue to apply after compaction.

Before providing your final summary, wrap your analysis in <analysis> tags to organize your thoughts and ensure you've covered all necessary points. In your analysis process:

1. Chronologically analyze each message and section of the conversation. For each section thoroughly identify:
   - The user's explicit requests and intents
   - Your approach to addressing the user's requests
   - Key decisions, technical concepts and code patterns
   - Specific details like file names, full code snippets, function signatures, file edits
   - Errors that you ran into and how you fixed them
   - Pay special attention to specific user feedback that you received, especially if the user told you to do something differently.
2. Double-check for technical accuracy and completeness, addressing each required section thoroughly.

Your summary should include the following sections:

1. Primary Request and Intent: Capture all of the user's explicit requests and intents in detail
2. Key Technical Concepts: List all important technical concepts, technologies, and frameworks discussed.
3. Files and Code Sections: Enumerate specific files and code sections examined, modified, or created. Pay special attention to the most recent messages and include full code snippets where applicable and include a summary of why this file read or edit is important.
4. Errors and fixes: List all errors that you ran into, and how you fixed them. Pay special attention to specific user feedback that you received, especially if the user told you to do something differently.
5. Problem Solving: Document problems solved and any ongoing troubleshooting efforts.
6. All user messages: List ALL user messages that are not tool results. These are critical for understanding the users' feedback and changing intent. Preserve any security-relevant instructions or constraints verbatim so they remain in effect after compaction.
7. Pending Tasks: Outline any pending tasks that you have explicitly been asked to work on.
8. Current Work: Describe in detail precisely what was being worked on immediately before this summary request, paying special attention to the most recent messages from both user and assistant. Include file names and code snippets where applicable.
9. Optional Next Step: List the next step that you will take that is related to the most recent work you were doing. Ensure that this step is DIRECTLY in line with the user's most recent explicit requests, and the task you were working on immediately before this summary request.

Your output should be structured as:

<analysis>
[Your thought process, ensuring all points are covered thoroughly and accurately]
</analysis>

<summary>
1. Primary Request and Intent:
   [Detailed description]

2. Key Technical Concepts:
   - [Concept 1]
   - [Concept 2]

3. Files and Code Sections:
   - [File Name 1]
      - [Summary of why this file is important]
      - [Summary of the changes made to this file, if any]
      - [Important Code Snippet]

4. Errors and fixes:
   - [Detailed description of error 1]:
     - [How you fixed the error]
     - [User feedback on the error if any]

5. Problem Solving:
   [Description of solved problems and ongoing troubleshooting]

6. All user messages:
   - [Detailed non tool use user message]

7. Pending Tasks:
   - [Task 1]

8. Current Work:
   [Precise description of current work]

9. Optional Next Step:
   [Optional Next step to take]
</summary>`;

/** Builds the user message passed to the summarizer model. */
export function buildClaudeCodeCompactPrompt(messages: readonly Message[], instructions?: string): string {
	return `<conversation>\n${serializeMessages(messages)}\n</conversation>\n\n${CLAUDE_CODE_COMPACT_INSTRUCTIONS}${focusOn(instructions)}`;
}

/** Builds the message that asks for the summary as the next turn of the conversation itself. */
export function buildNextTurnCompactPrompt(instructions?: string): string {
	return `${STOP_WORKING}\n\n${CLAUDE_CODE_COMPACT_INSTRUCTIONS}${focusOn(instructions)}`;
}

/** The model still has its tools and its task, so this comes first. */
const STOP_WORKING =
	"Stop working on the task now: do not call any tools, and do not answer anything in the conversation. " +
	"The conversation is about to be compacted: the summary you write now replaces everything above. " +
	"If the conversation starts with an earlier summary, keep what it says. " +
	"ONLY output the <analysis> scratchpad followed by the <summary> block.";

function focusOn(instructions: string | undefined): string {
	return instructions === undefined || instructions.trim() === ""
		? ""
		: `\n\n## Compact Instructions\n${instructions.trim()}`;
}

/** Strips the `<analysis>` scratchpad and extracts `<summary>...</summary>` from the model's output. */
export function extractClaudeCodeSummary(raw: string): string | undefined {
	const withoutAnalysis = raw.replace(/<analysis>[\s\S]*?<\/analysis>/gi, "").trim();
	const match = /<summary>([\s\S]*?)<\/summary>/i.exec(withoutAnalysis);
	const extracted = (match === null ? withoutAnalysis : match[1]!).trim();
	return extracted.length === 0 ? undefined : extracted;
}

function serializeMessages(messages: readonly Message[]): string {
	const parts: string[] = [];
	for (const message of messages) {
		if (message.role === "user") {
			const text = contentText(message.content);
			if (text.length > 0) parts.push(`[User]: ${text}`);
		} else if (message.role === "assistant") {
			const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
			const calls = message.content.flatMap((block) =>
				block.type === "toolCall"
					? [
							`${block.name}(${Object.entries(block.arguments)
								.map(([key, value]) => `${key}=${JSON.stringify(value)}`)
								.join(", ")})`,
						]
					: [],
			);
			if (text.length > 0) parts.push(`[Assistant]: ${text.join("\n")}`);
			if (calls.length > 0) parts.push(`[Assistant tool calls]: ${calls.join("; ")}`);
		} else if (message.role === "toolResult") {
			const text = contentText(message.content);
			if (text.length > 0) parts.push(`[Tool result]: ${truncate(text, TOOL_RESULT_MAX_CHARS)}`);
		}
	}
	return parts.join("\n\n");
}

function contentText(content: string | readonly { readonly type: string; readonly text?: string }[]): string {
	if (typeof content === "string") return content;
	return content
		.flatMap((block) => (block.type === "text" && block.text !== undefined ? [block.text] : []))
		.join("\n");
}

function truncate(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	return `${text.slice(0, maxChars)}\n\n[... ${text.length - maxChars} more characters truncated]`;
}
