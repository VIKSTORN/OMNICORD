// Bookmarks: long-press › Bookmark. Saved locally, open from Ω › Bookmarks or plugin settings.
import { Txt } from "@core/ui/components/SafeUI";

import { hideSheet, makeRow, patchMessageSheet } from "../shared/actionSheet";
import { addQuickActions } from "../shared/quick";
import { icon, Row, Scroll, Section } from "../shared/ui";
import { findByProps, findByStoreName, logger, omniPlugin, React, ReactNative as RN, showToast, url, useProxy } from "../vd";

interface Mark { id: string; channelId: string; guildId?: string; author: string; content: string; ts: number; savedAt: number; }
const defaults = { marks: [] as Mark[] };
type S = typeof defaults;
let undo: (() => void)[] = [];

export function jump(m: { id: string; channelId: string; guildId?: string; }) {
    const g = m.guildId ?? "@me";
    try {
        const R = findByProps("transitionToGuild");
        if (R?.transitionToGuild) return void R.transitionToGuild(g, m.channelId, m.id);
        const T = findByProps("transitionTo");
        if (T?.transitionTo) return void T.transitionTo(`/channels/${g}/${m.channelId}/${m.id}`);
    } catch (e) { logger.error("jump failed", e); }
    url.openURL(`https://discord.com/channels/${g}/${m.channelId}/${m.id}`);
}

const preview = (msg: any) => (msg.content?.replace(/\s+/g, " ").trim()
    || (msg.attachments?.length ? `📎 ${msg.attachments[0]?.filename ?? "attachment"}` : msg.embeds?.length ? "🔗 embed" : msg.stickerItems?.length ? "sticker" : "(empty)")).slice(0, 200);
const place = (m: Mark) => {
    const ch = findByStoreName("ChannelStore")?.getChannel?.(m.channelId);
    return ch?.name ? `#${ch.name}` : "DM";
};
const when = (t: number) => new Date(t).toLocaleDateString([], { day: "numeric", month: "short", year: "2-digit" });

export default omniPlugin<S>({
    id: "bookmarks",
    name: "Bookmarks",
    description: "Long-press a message › Bookmark. Jump back from Ω › Bookmarks or plugin settings",
    defaults,
    start(s) {
        const has = (id: string) => s.marks.some(m => m.id === id);
        undo.push(patchMessageSheet(msg => {
            if (!msg?.id) return;
            const saved = has(msg.id);
            return [makeRow(saved ? "Remove bookmark" : "Bookmark", icon("BookmarkIcon") ?? icon("ic_bookmark") ?? icon("ic_pin"), () => {
                if (saved) { s.marks = s.marks.filter(m => m.id !== msg.id); showToast("Bookmark removed"); }
                else {
                    const ch = findByStoreName("ChannelStore")?.getChannel?.(msg.channel_id);
                    s.marks = [{
                        id: msg.id, channelId: msg.channel_id, guildId: ch?.guild_id ?? undefined,
                        author: msg.author?.globalName ?? msg.author?.username ?? "?", content: preview(msg),
                        ts: new Date(msg.timestamp ?? Date.now()).getTime(), savedAt: Date.now(),
                    }, ...s.marks];
                    showToast("Bookmarked", icon("check"));
                }
                hideSheet();
            }, "omni-bookmark")];
        }));
        undo.push(addQuickActions({
            id: "bookmarks", order: 35, icon: ["BookmarkIcon", "ic_bookmark", "ic_pin"],
            label: () => `Bookmarks (${s.marks.length})`, sub: "Jump to a saved message",
            choices: () => s.marks.length
                ? s.marks.slice(0, 30).map(m => ({ label: `${m.author} · ${place(m)}: ${m.content.slice(0, 50)}`, run: () => jump(m) }))
                : [{ label: "No bookmarks: long-press a message › Bookmark", run: () => { } }],
        }));
    },
    stop() { undo.splice(0).forEach(u => u()); },
    Settings({ storage }) {
        useProxy(storage);
        const [q, setQ] = React.useState("");
        const list = storage.marks.filter(m => !q || (m.content + m.author).toLowerCase().includes(q.toLowerCase()));
        const del = (id: string) => void (storage.marks = storage.marks.filter(m => m.id !== id));
        return (
            <Scroll>
                <RN.TextInput value={q} onChangeText={setQ} placeholder="Search bookmarks" placeholderTextColor="#949ba4"
                    style={{ color: "#fff", backgroundColor: "#0003", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }} />
                <Section title={`Saved (${list.length}) · tap to jump`}>
                    {list.map(m => <Row key={m.id} label={`${m.author} · ${place(m)} · ${when(m.ts)}`} sub={m.content} onPress={() => jump(m)}
                        trailing={<RN.Pressable hitSlop={12} onPress={() => del(m.id)}><Txt style={{ color: "#f23f43", fontSize: 18 }}>✕</Txt></RN.Pressable>} />)}
                    {!list.length ? <Txt style={{ color: "#949ba4", fontSize: 13, padding: 14 }}>{q ? "No match." : "Long-press any message › Bookmark."}</Txt> : null}
                </Section>
            </Scroll>
        );
    },
});
