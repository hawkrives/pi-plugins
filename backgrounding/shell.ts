// The shell scripts that start, follow and stop a command on the machine it runs on. All that is known of a command is
// in its folder there, so a call, a later call and the next start of Pi can each pick it up:
//
//   log     its output, as it comes
//   pid     its process group and session
//   boot    which start of the machine it belongs to (Linux)
//   move    someone asks the call that follows it to let go
//   moved   that call did
//   code    its exit code, once it ended
//   read    the call that followed it has all of its output

/** A following call ended because the command goes on without it. A command may exit with it too: see `CHECK_MOVED`. */
export const MOVED_CODE = 197;
/** There is nothing to follow: the command was never started, or its folder is gone. */
export const GONE_CODE = 198;

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** The folder of command `key`, private to the user that runs it. */
const folder = (key: string) => `
root="\${TMPDIR:-/tmp}/pi-backgrounding-\${EUID:-$(id -u)}"
d="$root"/${quote(key)}
boot_id() { { read -r b </proc/sys/kernel/random/boot_id; } 2>/dev/null && printf %s "$b"; }
alive() {
	[ -f "$d/pid" ] && [ "$(cat "$d/boot")" = "$(boot_id)" ] && kill -0 -- "-$(cat "$d/pid")" 2>/dev/null
}`;

/** Runs command $1 and keeps its output and its exit code in folder $2. */
const KEEP = `"$BASH" -c "$1" >"$2/log" 2>&1
printf %s $? >"$2/code.new"
mv "$2/code.new" "$2/code"`;

/**
 * Starts `command` in a session of its own, as Pi ends the session of a call with the call, and on another machine with
 * the connection to it. Without bash or a way to start a session, the command runs as it would without this plugin, as it does on
 * Windows, where nothing may outlive its call.
 */
const start = (command: string, sessionKeys: string) => `
case "$OSTYPE" in msys* | cygwin*) windows=1 ;; esac
[ -z "$windows" ] && [ -n "$BASH_VERSION" ] && { command -v setsid || command -v perl; } >/dev/null || exec "\${BASH:-sh}" -c ${quote(command)}
mkdir -p -m 700 "$root" && [ -O "$root" ] || { echo "backgrounding: can't use $root"; exit 1; }
# A call's folder is kept until the next call: should Pi stop before it stored the result, it reads it again here.
for old in "$root"/${sessionKeys}*; do [ -f "$old/read" ] && rm -rf "$old"; done
mkdir -m 700 "$d" || exit 1
boot_id >"$d/boot"
: >"$d/log"
# macOS has no setsid command, and does have Perl.
if command -v setsid >/dev/null; then set -- setsid; else set -- perl -e 'use POSIX; POSIX::setsid(); exec @ARGV'; fi
"$@" "$BASH" -c ${quote(KEEP)} keep ${quote(command)} "$d" >/dev/null 2>&1 </dev/null &
printf %s $! >"$d/pid"`;

/** Prints the log as it grows, until the command ends (its exit code) or this is asked to let go. */
const follow = `
at=1
n=0
while :; do
	ended=
	[ -f "$d/code" ] && ended=1
	size=$(($(wc -c <"$d/log")))
	if [ "$size" -ge "$at" ]; then
		tail -c "+$at" "$d/log" | head -c "$((size - at + 1))"
		at=$((size + 1))
	fi
	[ -n "$ended" ] && { : >"$d/read"; exit "$(cat "$d/code")"; }
	[ -f "$d/move" ] && { : >"$d/moved"; exit ${MOVED_CODE}; }
	n=$((n + 1))
	if [ $n -lt 10 ]; then sleep 0.02; elif [ $n -lt 30 ]; then sleep 0.1; else sleep 0.5; fi
done`;

/** Starts `command` and follows it; with `background`, only starts it. `sessionKeys`: how the session's keys begin. */
export const run = (key: string, command: string, sessionKeys: string, background: boolean) =>
	`${folder(key)}\n${start(command, sessionKeys)}\n${background ? ': >"$d/move"' : ""}\n${follow}`;

/** Follows a command that an earlier start of Pi started. */
export const followAgain = (key: string) => `${folder(key)}\n[ -f "$d/pid" ] || exit ${GONE_CODE}\n${follow}`;

/** Asks the call that follows the command to let go. */
export const letGo = (key: string) => `${folder(key)}\n: >"$d/move"`;

/** Prints the log's path if the command goes on without its call. Removes what started over a week ago and has ended. */
export const checkMoved = (key: string) => `${folder(key)}
[ -f "$d/moved" ] || exit 0
printf %s "$d/log"
find "$root" -mindepth 2 -maxdepth 2 -name pid -mtime +7 2>/dev/null |
	while read -r old; do d="\${old%/pid}"; alive || rm -rf "$d"; done`;

/** How much of the log's end a report has, in bytes. */
const TAIL_BYTES = 2000;

/** Waits up to `seconds` for the end, then prints a report: see `readReport`. */
export const wait = (key: string, seconds: number) => `${folder(key)}
i=0
while [ $i -lt ${Math.ceil(seconds)} ] && [ ! -f "$d/code" ] && alive; do sleep 1; i=$((i + 1)); done
if [ ! -f "$d/code" ] && ! alive; then sleep 0.2; fi
if [ -f "$d/code" ]; then echo "ended $(cat "$d/code")"; elif alive; then echo running; else echo lost; fi
if [ -f "$d/log" ]; then
	changed=$(stat -c %Y "$d/log" 2>/dev/null || stat -f %m "$d/log")
	echo "$(($(date +%s) - changed)) $(($(wc -c <"$d/log")))"
	tail -c ${TAIL_BYTES} "$d/log"
else
	echo "0 0"
fi`;

/** Ends the command and everything in its process group: asked first, then made to. */
export const stop = (key: string) => `${folder(key)}
alive || exit 0
pid=$(cat "$d/pid")
kill -TERM -- "-$pid" 2>/dev/null
i=0
while [ $i -lt 20 ] && alive; do sleep 0.1; i=$((i + 1)); done
alive && kill -KILL -- "-$pid" 2>/dev/null
exit 0`;

export type Report = {
	/** `lost`: it is gone without an exit code: killed, or the machine restarted. */
	readonly state: "running" | "ended" | "lost";
	readonly exitCode?: number;
	/** Since it last printed something. */
	readonly quietSeconds: number;
	/** Whether the log has more than `output`. */
	readonly cut: boolean;
	/** The log's end. */
	readonly output: string;
};

export function readReport(text: string): Report {
	const [first = "", second = "", ...rest] = text.split("\n");
	const [state, code] = first.split(" ");
	const [quiet, size] = second.split(" ").map(Number);
	if (state !== "running" && state !== "ended" && state !== "lost")
		throw new Error(`backgrounding: the machine gave no report: ${text.slice(0, 200)}`);
	return {
		state,
		...(state === "ended" ? { exitCode: Number(code) } : {}),
		quietSeconds: quiet ?? 0,
		cut: (size ?? 0) > TAIL_BYTES,
		output: rest.join("\n"),
	};
}
