// Hides secrets in text that is about to leave this machine. A secret is known only by its form: a token as its issuer
// writes it, a private key, a value that is named as a secret (`SOME_TOKEN=value`), or the password in a URL. Any other
// password looks like any other word, and stays.
// Ported from mosa (rex-orca), src/secrets.rs, whose approach comes from standard-envs/rex-agent-teams (MIT).

export const HIDDEN = "[secret hidden]";

const TOKEN = new RegExp(
	[
		// GitLab.
		String.raw`gl(?:pat|oas|dt|rt|rtr|cbt|ptt|ft|imt|agent|wt|soat|ffct)-[\w-]{20,}(?:\.[\w-]+)*`,
		// GitHub. Some hold a JSON web token.
		String.raw`(?:gh[opsur]_|github_pat_)[\w-]{20,}(?:\.[\w-]+)*`,
		// Anthropic, OpenAI and OpenRouter.
		String.raw`sk-(?:ant|proj|or)-[\w-]{20,}|\bsk-[\w-]{20,}`,
		// AWS.
		String.raw`\b(?:AKIA|ASIA)[A-Z0-9]{16}\b`,
		// Google.
		String.raw`AIza[\w-]{35,}|\bya29\.[\w-]{20,}`,
		// HashiCorp Vault.
		String.raw`hv[sbr]\.[\w-]{24,}`,
		// Slack and Stripe.
		String.raw`xox[abprs]-[\w-]{10,}|[sr]k_live_[A-Za-z0-9]{16,}`,
		// Linear, Hugging Face, npm, Grafana and Atlassian.
		String.raw`(?:lin_api|\bhf|npm)_[A-Za-z0-9]{30,}|glsa_\w{30,}|ATATT[\w=-]{30,}`,
		// A JSON web token.
		String.raw`eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}`,
	].join("|"),
	"g",
);

/** A private key, or as much of one as there is: either end may be cut off. */
const PRIVATE_KEY = new RegExp(
	[
		"-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----",
		String.raw`(?:(?:[\s\S]*?)-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|(?:\\n|[A-Za-z0-9+/=\s>:,-]){40,})`,
		// Only from where a run starts: from each of its characters, a long one would take minutes.
		"|(?<![A-Za-z0-9+/=])[A-Za-z0-9+/=]{40}[^-]*-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----",
	].join(""),
	"g",
);

/** A value whose name says that it is a secret. */
const NAMED =
	/(KEY=["']?|(?:[Tt][Oo][Kk][Ee][Nn]|[Ss][Ee][Cc][Rr][Ee][Tt]|[Pp][Aa][Ss][Ss][Ww][Oo]?[Rr]?[Dd]|[Aa][Pp][Ii][_-]?[Kk][Ee][Yy])["']?[ \t]*[:=][ \t]*["']?|\b[Bb][Ee][Aa][Rr][Ee][Rr] )([\w+/=.~-]{16,})/g;

const URL_PASSWORD = /(\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s:/@?#]*:)([^\s@/?#]+)@(sha256:)?/g;

/** A real one has a digit. A word that stands for one seldom does. */
const real = (value: string) => /[0-9]/.test(value);

/** Whether the password in a URL only shows where one goes. */
const placeholder = (password: string) =>
	/^[$<{%*]/.test(password) || /^(password|passwd|pass|pw|secret)$/i.test(password);

/** `text` with the secrets that can be recognized replaced. */
export function hide(text: string): string {
	return (
		text
			.replace(PRIVATE_KEY, HIDDEN)
			.replace(TOKEN, (found) => (real(found) ? HIDDEN : found))
			.replace(NAMED, (found, name: string, value: string) => (real(value) ? `${name}${HIDDEN}` : found))
			// `docker://image:tag@sha256:…` holds no password.
			.replace(URL_PASSWORD, (found, start: string, password: string, digest: string | undefined) =>
				digest !== undefined || placeholder(password) ? found : `${start}${HIDDEN}@`,
			)
	);
}
