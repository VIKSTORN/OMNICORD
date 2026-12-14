// Quiet Hours: switch to Do Not Disturb (or any status) on a schedule, restore your status after.
import { addQuickActions } from "../shared/quick";
import { Input, Row, Scroll, Section, Switch } from "../shared/ui";
import { findByProps, findByStoreName, logger, omniPlugin, showToast, useProxy } from "../vd";

const STATUSES = ["dnd", "idle", "invisible", "online"] as const;
const LABEL: Record<string, string> = { dnd: "⛔ Do Not Disturb", idle: "🌙 Idle", invisible: "⚫ Invisible", online: "🟢 Online" };
const defaults = { enabled: true, start: "23:00", end: "07:00", status: "dnd", weekdaysOnly: false, active: false, prev: "online" };
type S = typeof defaults;
let undo: (() => void)[] = [];

export function getStatus(): string {
    try {
        const v = findByStoreName("UserSettingsProtoStore")?.settings?.status?.status?.value;
        if (v) return v;
        const me = findByStoreName("UserStore")?.getCurrentUser?.()?.id;
        return findByStoreName("PresenceStore")?.getStatus?.(me) ?? "online";
    } catch { return "online"; }
}

export async function setStatus(status: string) {
    try {
        const A = findByProps("PreloadedUserSettingsActionCreators")?.PreloadedUserSettingsActionCreators;
        if (A?.updateAsync) { await A.updateAsync("status", (x: any) => { x.status = { value: status }; }, 0); return true; }
    } catch (e) { logger.warn("status via proto failed", e); }
    try {
        const H = findByProps("getAPIBaseURL", "patch") ?? findByProps("getAPIBaseURL");
        await H.patch({ url: "/users/@me/settings", body: { status } });
        return true;
    } catch (e) { logger.error("status via REST failed", e); }
    return false;
}

const mins = (hm: string) => { const m = hm.trim().match(/^(\d{1,2})[:h]?(\d{2})?$/); return m ? (+m[1] % 24) * 60 + +(m[2] ?? 0) : NaN; };

export function inWindow(s: S, d = new Date()) {
    const a = mins(s.start), b = mins(s.end), n = d.getHours() * 60 + d.getMinutes();
    if (isNaN(a) || isNaN(b) || a === b) return false;
    const overnight = a > b;
    const inside = overnight ? n >= a || n < b : n >= a && n < b;
    if (!inside || !s.weekdaysOnly) return inside;
    // weekday of the evening the window started (Fri 23:00 → Sat 07:00 counts as Friday)
    const startDay = (d.getDay() + (overnight && n < b ? 6 : 0)) % 7;
    return overnight ? startDay <= 4 : startDay >= 1 && startDay <= 5;
}

export default omniPlugin<S>({
    id: "quiet-hours",
    name: "Quiet Hours",
    description: "Auto Do Not Disturb at night (or any hours), your status comes back after",
    defaults,
    start(s) {
        const tick = async () => {
            const want = s.enabled && inWindow(s);
            if (want && !s.active) {
                const cur = getStatus();
                if (cur === s.status) return void (s.active = true, s.prev = cur);
                s.prev = cur;
                if (await setStatus(s.status)) { s.active = true; showToast(`Quiet hours: ${LABEL[s.status]} until ${s.end}`); }
            } else if (!want && s.active) {
                s.active = false;
                // only restore if you didn't change it yourself meanwhile
                if (getStatus() === s.status && s.prev !== s.status && await setStatus(s.prev)) showToast(`Quiet hours over: back to ${LABEL[s.prev] ?? s.prev}`);
            }
        };
        setTimeout(tick, 4000);
        const iv = setInterval(tick, 30_000);
        undo.push(() => clearInterval(iv));
        undo.push(addQuickActions({
            id: "quiet-hours", order: 45, keepOpen: true, icon: ["MoonIcon", "ic_status_dnd", "ic_notifications_off"],
            label: "Quiet hours", sub: () => s.enabled ? `${s.start}–${s.end} · ${LABEL[s.status]}${s.active ? " · now" : ""}` : "Off",
            toggled: () => s.enabled,
            run: () => { s.enabled = !s.enabled; tick(); },
        }));
    },
    async stop(s) {
        undo.splice(0).forEach(u => u());
        if (s.active) { s.active = false; if (getStatus() === s.status) await setStatus(s.prev); }
    },
    Settings({ storage }) {
        useProxy(storage);
        return (
            <Scroll>
                <Section>
                    <Switch store={storage} k="enabled" label="Quiet hours on" sub={storage.active ? "Active now" : undefined} />
                    <Input store={storage} k="start" title="From (HH:MM)" placeholder="23:00" />
                    <Input store={storage} k="end" title="To (HH:MM)" placeholder="07:00" />
                    <Switch store={storage} k="weekdaysOnly" label="School / work nights only" sub="Sun–Thu nights (or Mon–Fri days)" />
                </Section>
                <Section title="Status during quiet hours">
                    {STATUSES.map(st => <Row key={st} label={LABEL[st] + (storage.status === st ? "  ✓" : "")} onPress={() => void (storage.status = st)} />)}
                </Section>
                <Section>
                    <Row label="Test: set status now" sub="Checks your Discord version supports it" onPress={async () => showToast(await setStatus(storage.status) ? "Status changed" : "Couldn't change status")} />
                </Section>
            </Scroll>
        );
    },
});
