// Send Guard: asks before sending risky messages (@everyone/@here, secrets, walls of text).
// Cancelled text is copied to the clipboard so nothing is lost.
import { Input, Scroll, Section, Switch } from "../shared/ui";
import { clipboard, findByProps, instead, omniPlugin, ReactNative as RN, showToast, useProxy } from "../vd";

const defaults = { pings: true, secrets: true, long: true, maxLength: "1200", words: "" };
type S = typeof defaults;
let undo: (() => void)[] = [];

/** Other plugins (Send Later) set this to skip the prompt for messages already confirmed. */
let bypass = 0;
export const sendUnguarded = <T,>(fn: () => T): T => { bypass++; try { return fn(); } finally { bypass--; } };

const SECRETS: [string, RegExp][] = [
    ["a Discord token", /\b[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,40}\b/],
    ["an API key", /\b(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abpr]-[A-Za-z0-9-]{10,})\b/],
    ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ["a password", /\b(password|passwd|mot de passe|mdp|pwd)\s*[:=]\s*\S{4,}/i],
    ["a card number", /\b(?:\d[ -]?){15,16}\b/],
];

export function risks(content: string, s: S) {
    const out: string[] = [];
    if (s.pings && /@(everyone|here)\b/.test(content)) out.push("pings @everyone/@here");
    if (s.secrets) for (const [what, re] of SECRETS) if (re.test(content)) out.push(`looks like ${what}`);
    const max = parseInt(s.maxLength) || 0;
    if (s.long && max && content.length > max) out.push(`is long (${content.length} chars)`);
    const words = s.words.split(",").map(w => w.trim().toLowerCase()).filter(Boolean);
    const hit = words.find(w => content.toLowerCase().includes(w));
    if (hit) out.push(`contains "${hit}"`);
    return out;
}

export default omniPlugin<S>({
    id: "send-guard",
    name: "Send Guard",
    description: "Asks before sending @everyone/@here, tokens/passwords or walls of text. Cancel = text copied back",
    defaults,
    start(s) {
        const M = findByProps("sendMessage", "receiveMessage");
        if (!M) return;
        undo.push(instead("sendMessage", M, (args: any[], orig: any) => {
            const content = args[1]?.content;
            if (bypass || typeof content !== "string" || !content) return orig(...args);
            const r = risks(content, s);
            if (!r.length) return orig(...args);
            return new Promise(resolve => {
                const cancel = () => {
                    clipboard.setString(content);
                    showToast("Not sent: text copied, paste to edit");
                    resolve(undefined);
                };
                RN.Alert.alert("Send this message?", `It ${r.join(", ")}.`, [
                    { text: "Cancel", style: "cancel", onPress: cancel },
                    { text: "Send", onPress: () => resolve(orig(...args)) },
                ], { cancelable: true, onDismiss: cancel });
            });
        }));
    },
    stop() { undo.splice(0).forEach(u => u()); },
    Settings({ storage }) {
        useProxy(storage);
        return (
            <Scroll>
                <Section title="Ask before sending when the message…">
                    <Switch store={storage} k="pings" label="Pings @everyone / @here" />
                    <Switch store={storage} k="secrets" label="Looks like a secret" sub="Discord token, API keys, private keys, password=…, card numbers" />
                    <Switch store={storage} k="long" label="Is very long" />
                    <Input store={storage} k="maxLength" title="Long = more than (characters)" placeholder="1200" />
                    <Input store={storage} k="words" title="Or contains (comma separated)" placeholder="my address, phone number" />
                </Section>
            </Scroll>
        );
    },
});
