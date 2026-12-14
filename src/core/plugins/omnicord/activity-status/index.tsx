// Activity Status: a Rich Presence that shows WHAT you're doing on Discord (DMs, server, voice, browsing),
// never who you talk to or where. Only fixed texts are sent, no names / ids.
import { addQuickActions } from "../shared/quick";
import { Input, Scroll, Section, Switch } from "../shared/ui";
import { findByStoreName, FluxDispatcher, logger, omniPlugin, React, ReactNative as RN, useProxy } from "../vd";

const defaults = {
    enabled: true,
    name: "Discord",
    dm: "💬 Chatting in DMs",
    group: "👥 In a group chat",
    server: "🏠 Chatting in a server",
    thread: "🧵 Reading a thread",
    voice: "🎙️ In a voice call",
    browse: "👀 Browsing",
    away: "",                // text when the app is in background; empty = hide the activity
    sub: "on mobile",
    timerPerActivity: true,  // reset the timer each time the activity changes
};
type S = typeof defaults;

const SOCKET = "OmnicordActivity";
let undo: (() => void)[] = [];
let last = "";
let since = Date.now();
const sessionStart = Date.now();

function current(s: S): string {
    const SC = findByStoreName("SelectedChannelStore");
    if (SC?.getVoiceChannelId?.()) return s.voice;
    if (RN.AppState.currentState !== "active") return s.away;
    const ch = findByStoreName("ChannelStore")?.getChannel?.(SC?.getChannelId?.());
    if (!ch) return s.browse;
    if (ch.type === 1) return s.dm;
    if (ch.type === 3) return s.group;
    if ([10, 11, 12].includes(ch.type)) return s.thread;
    return s.server;
}

function push(s: S, force = false) {
    const text = s.enabled ? current(s).trim() : "";
    if (text === last && !force) return;
    if (text !== last && s.timerPerActivity) since = Date.now();
    last = text;
    const activity = text ? {
        name: s.name.trim() || "Discord", type: 0, flags: 1,
        details: text, ...(s.sub.trim() ? { state: s.sub.trim() } : {}),
        timestamps: { start: s.timerPerActivity ? since : sessionStart },
    } : null;
    try { FluxDispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity, pid: 2313, socketId: SOCKET } as any); } catch (e) { logger.error("activity status", e); }
}

export default omniPlugin<S>({
    id: "activity-status",
    name: "Activity Status",
    description: "Shows what you're doing on Discord (DMs, server, voice, browsing) without who or where",
    defaults,
    start(s) {
        last = "";
        const h = () => setTimeout(() => push(s), 300);
        const events = ["CHANNEL_SELECT", "VOICE_CHANNEL_SELECT", "RTC_CONNECTION_STATE"];
        events.forEach(e => FluxDispatcher.subscribe(e, h));
        const app = RN.AppState.addEventListener("change", h);
        const iv = setInterval(() => push(s), 20_000);
        undo.push(() => { events.forEach(e => FluxDispatcher.unsubscribe(e, h)); app.remove(); clearInterval(iv); });
        undo.push(addQuickActions({
            id: "activity-status", order: 55, keepOpen: true, icon: ["GameControllerIcon", "ic_activity_24px", "ActivitiesIcon"],
            label: "Activity status", sub: () => s.enabled ? (last || "Hidden right now") : "Off",
            toggled: () => s.enabled,
            run: () => { s.enabled = !s.enabled; push(s, true); },
        }));
        push(s, true);
    },
    stop() {
        undo.splice(0).forEach(u => u());
        last = "";
        try { FluxDispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity: null, pid: 2313, socketId: SOCKET } as any); } catch { }
    },
    Settings({ storage }) {
        useProxy(storage);
        React.useEffect(() => { const t = setTimeout(() => push(storage, true), 800); return () => clearTimeout(t); });
        return (
            <Scroll>
                <Section title="Privacy">
                    <Switch store={storage} k="enabled" label="Show my activity" sub="Only these texts are shared: never names, servers, channels or people" />
                </Section>
                <Section title="Texts (shown as Playing <name>)">
                    <Input store={storage} k="name" title="Name" placeholder="Discord" />
                    <Input store={storage} k="dm" title="In a DM" />
                    <Input store={storage} k="group" title="In a group DM" />
                    <Input store={storage} k="server" title="In a server channel" />
                    <Input store={storage} k="thread" title="In a thread / forum" />
                    <Input store={storage} k="voice" title="In voice" />
                    <Input store={storage} k="browse" title="Elsewhere in the app" />
                    <Input store={storage} k="away" title="App in background (empty = hide)" placeholder="💤 Away" />
                    <Input store={storage} k="sub" title="Second line (empty = none)" placeholder="on mobile" />
                </Section>
                <Section>
                    <Switch store={storage} k="timerPerActivity" label="Timer per activity" sub="Off = time since Discord opened" />
                </Section>
            </Scroll>
        );
    },
});
