// Send Later: /later 30m text, /later 21:30 text. Sent on time while Omnicord is running.
import { Txt } from "@core/ui/components/SafeUI";

import { sendUnguarded } from "../send-guard";
import { addQuickActions } from "../shared/quick";
import { Row, Scroll, Section, Switch } from "../shared/ui";
import { findByProps, findByStoreName, logger, omniPlugin, registerCommand, showConfirmationAlert, showToast, useProxy } from "../vd";

interface Job { id: string; channelId: string; content: string; at: number; }
const defaults = { queue: [] as Job[], sendMissed: true, missedLimitH: "12" };
type S = typeof defaults;
let undo: (() => void)[] = [];

const UNITS: Record<string, number> = { s: 1e3, m: 6e4, min: 6e4, h: 36e5, d: 864e5, j: 864e5 };

/** "30m", "1h30m", "2d", "21:30", "9h45", "tomorrow 9:00" / "demain 9:00" → timestamp. */
export function parseWhen(raw: string, now = Date.now()): number | undefined {
    let t = raw.trim().toLowerCase();
    let dayOffset = 0;
    const tm = t.match(/^(tomorrow|tmrw|demain)\s*/);
    if (tm) { dayOffset = 1; t = t.slice(tm[0].length); }
    const clock = t.match(/^(\d{1,2})(?:([:h])(\d{2})?)?$/);
    if (clock && (dayOffset || clock[2] === ":" || clock[3])) {
        const h = +clock[1], m = +(clock[3] ?? 0);
        if (h > 23 || m > 59) return;
        const d = new Date(now);
        d.setHours(h, m, 0, 0);
        d.setDate(d.getDate() + dayOffset);
        if (!dayOffset && d.getTime() <= now) d.setDate(d.getDate() + 1);
        return d.getTime();
    }
    if (dayOffset && !t) return now + 864e5;
    const parts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(min|s|m|h|d|j)/g)];
    if (!parts.length || parts.map(p => p[0]).join("").replace(/\s/g, "") !== t.replace(/\s/g, "")) return;
    const ms = parts.reduce((n, p) => n + parseFloat(p[1]) * UNITS[p[2]], 0);
    return ms > 0 ? now + ms + dayOffset * 864e5 : undefined;
}

const fmt = (at: number) => {
    const d = new Date(at), today = new Date();
    const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === today.toDateString() ? hm : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${hm}`;
};
const where = (channelId: string) => {
    const ch = findByStoreName("ChannelStore")?.getChannel?.(channelId);
    return ch?.name ? `#${ch.name}` : ch?.rawRecipients?.[0]?.username ? `@${ch.rawRecipients[0].username}` : "DM";
};

function send(job: Job) {
    const M = findByProps("sendMessage", "receiveMessage");
    const nonce = (BigInt(Date.now() - 1420070400000) << 22n).toString();
    return sendUnguarded(() => M.sendMessage(job.channelId, { content: job.content, tts: false, invalidEmojis: [], validNonShortcutEmojis: [] }, undefined, { nonce }));
}

export default omniPlugin<S>({
    id: "send-later",
    name: "Send Later",
    description: "Schedule messages: /later 30m hello, /later 21:30 text, /later tomorrow 9:00 text",
    defaults,
    start(s) {
        const remove = (id: string) => void (s.queue = s.queue.filter(j => j.id !== id));
        const tick = (first = false) => {
            const now = Date.now();
            const due = s.queue.filter(j => j.at <= now);
            if (!due.length) return;
            for (const j of due) {
                remove(j.id);
                const lateH = (now - j.at) / 36e5;
                if (first && (!s.sendMissed || lateH > (parseFloat(s.missedLimitH) || 0))) {
                    showToast(`Skipped missed message to ${where(j.channelId)} (app was closed)`);
                    continue;
                }
                try { send(j); showToast(`Sent scheduled message to ${where(j.channelId)}`); } catch (e) { logger.error("send later failed", e); showToast(`Send Later failed: ${e}`); }
            }
        };
        tick(true);
        const iv = setInterval(() => tick(), 10_000);
        undo.push(() => clearInterval(iv));

        const Bot = findByProps("sendBotMessage");
        const opt = (name: string, description: string) => ({ name, displayName: name, description, displayDescription: description, type: 3, required: true });
        undo.push(registerCommand({
            name: "later", displayName: "later", description: "Send a message later", displayDescription: "Send a message later",
            options: [opt("when", "30m, 2h, 1h30m, 21:30, tomorrow 9:00"), opt("text", "Message to send")],
            applicationId: "-1", inputType: 1, type: 1,
            execute(args: any[], ctx: any) {
                const get = (n: string) => args.find(a => a.name === n)?.value as string ?? "";
                const at = parseWhen(get("when")), content = get("text");
                if (!at) return void Bot.sendBotMessage(ctx.channel.id, `Can't read "${get("when")}". Try 30m, 2h, 1h30m, 21:30, tomorrow 9:00`);
                if (!content) return void Bot.sendBotMessage(ctx.channel.id, "Nothing to send");
                s.queue = [...s.queue, { id: Math.random().toString(36).slice(2), channelId: ctx.channel.id, content, at }];
                Bot.sendBotMessage(ctx.channel.id, `⏰ Will send at **${fmt(at)}** (keep Omnicord running). Cancel in Ω › Scheduled.`);
            },
        } as any));

        undo.push(addQuickActions({
            id: "send-later", order: 40, icon: ["ClockIcon", "ic_timer", "ic_clock", "ic_history"],
            label: () => `Scheduled (${s.queue.length})`, sub: () => s.queue.length ? `Next ${fmt(Math.min(...s.queue.map(j => j.at)))}` : "Use /later 30m text",
            choices: () => s.queue.length
                ? [...s.queue].sort((a, b) => a.at - b.at).map(j => ({ label: `✕ ${fmt(j.at)} ${where(j.channelId)}: ${j.content.slice(0, 40)}`, run: () => { remove(j.id); showToast("Cancelled"); } }))
                : [{ label: "Nothing scheduled", run: () => { } }],
        }));
    },
    stop() { undo.splice(0).forEach(u => u()); },
    Settings({ storage }) {
        useProxy(storage);
        const q = [...storage.queue].sort((a, b) => a.at - b.at);
        return (
            <Scroll>
                <Section title="How">
                    <Txt style={{ color: "#b5bac1", fontSize: 13, padding: 14 }}>/later 30m text · /later 1h30m text · /later 21:30 text · /later tomorrow 9:00 text{"\n"}Sent while Omnicord runs (background ok, not force-closed).</Txt>
                </Section>
                <Section title={`Scheduled (${q.length}) · tap to cancel`}>
                    {q.map(j => <Row key={j.id} label={`${fmt(j.at)} · ${where(j.channelId)}`} sub={j.content.slice(0, 100)} danger
                        onPress={() => showConfirmationAlert({ title: "Cancel this message?", content: j.content.slice(0, 200), confirmText: "Cancel it", onConfirm: () => void (storage.queue = storage.queue.filter(x => x.id !== j.id)) })} />)}
                    {!q.length ? <Txt style={{ color: "#949ba4", fontSize: 13, padding: 14 }}>Nothing scheduled.</Txt> : null}
                </Section>
                <Section title="If Omnicord was closed at send time">
                    <Switch store={storage} k="sendMissed" label="Send missed messages on next open" />
                    <Row label={`Unless later than ${storage.missedLimitH}h`} sub="Tap to cycle 1 / 6 / 12 / 24h"
                        onPress={() => { const o = ["1", "6", "12", "24"]; storage.missedLimitH = o[(o.indexOf(storage.missedLimitH) + 1) % o.length]; }} />
                </Section>
            </Scroll>
        );
    },
});
