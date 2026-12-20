"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Camera, Check, Loader2, Search, Users, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getMessageableMembers,
  getOrCreateDirectConversation,
} from "@/actions/messages";
import { createGroupConversation } from "@/actions/group-chat";
import { cn } from "@/lib/utils";

type MessageableMember = {
  id: string;
  name: string | null;
  email: string;
  imageUrl: string | null;
};

type ComposeMode = "direct" | "group";

export function NewMessageDialog({
  open,
  onOpenChange,
  isSystemAdmin = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isSystemAdmin?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<ComposeMode>("direct");
  const [members, setMembers] = useState<MessageableMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [groupTitle, setGroupTitle] = useState("");
  const [groupAvatarUrl, setGroupAvatarUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode("direct");
    setSearch("");
    setGroupTitle("");
    setGroupAvatarUrl(null);
    setSelectedIds([]);
    setError(null);
    setLoading(true);
    getMessageableMembers()
      .then(setMembers)
      .catch(() => setMembers([]))
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (open) setTimeout(() => searchRef.current?.focus(), 100);
  }, [open, mode]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name?.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q),
    );
  }, [members, search]);

  const selectedMembers = useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((m): m is MessageableMember => Boolean(m));
  }, [members, selectedIds]);

  function selectMember(member: MessageableMember) {
    if (mode === "group") {
      setSelectedIds((prev) =>
        prev.includes(member.id)
          ? prev.filter((id) => id !== member.id)
          : [...prev, member.id],
      );
      return;
    }
    startTransition(async () => {
      setError(null);
      const result = await getOrCreateDirectConversation(member.id);
      if (result.ok) {
        onOpenChange(false);
        window.dispatchEvent(
          new CustomEvent("inbox:thread-created", {
            detail: {
              threadId: result.data,
              kind: "direct",
              name: member.name ?? member.email,
              subtitle: member.name ? member.email : "",
              logoUrl: null,
              peerImageUrl: member.imageUrl,
              peerMemberIds: [member.id],
            },
          }),
        );
        router.push(`/dashboard/messages/${result.data}`);
      } else {
        setError(result.error);
      }
    });
  }

  async function handlePhotoSelected(file: File | undefined) {
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: form });
      const body = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !body.url) {
        throw new Error(body.error || "Photo upload failed");
      }
      setGroupAvatarUrl(body.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Photo upload failed");
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  }

  function handleCreateGroup() {
    if (!groupTitle.trim() || selectedIds.length === 0) return;
    startTransition(async () => {
      setError(null);
      const result = await createGroupConversation({
        title: groupTitle,
        memberIds: selectedIds,
        avatarUrl: groupAvatarUrl,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onOpenChange(false);
      window.dispatchEvent(
        new CustomEvent("inbox:thread-created", {
          detail: {
            threadId: result.data.threadId,
            kind: "group",
            name: result.data.title,
            subtitle: `${result.data.memberIds.length} members`,
            logoUrl: result.data.avatarUrl,
            peerImageUrl: null,
            peerMemberIds: selectedIds,
          },
        }),
      );
      router.push(`/dashboard/messages/${result.data.threadId}`);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === "group" ? "New group chat" : "New message"}
          </DialogTitle>
        </DialogHeader>

        {isSystemAdmin && (
          <div className="grid grid-cols-2 gap-xs rounded-lg border border-border/60 bg-surface/40 p-xs">
            <button
              type="button"
              onClick={() => {
                setMode("direct");
                setError(null);
              }}
              className={cn(
                "rounded-md py-s text-s font-medium transition-colors",
                mode === "direct"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Direct message</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("group");
                setError(null);
              }}
              className={cn(
                "flex items-center justify-center gap-xs rounded-md py-s text-s font-medium transition-colors",
                mode === "group"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Users className="size-3.5" />
              <span>New group</span>
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-m py-s text-s text-destructive">
            {error}
          </div>
        )}

        {mode === "group" && (
          <div className="flex flex-col gap-m">
            <div className="flex items-center gap-m">
              <div className="relative shrink-0">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handlePhotoSelected(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploadingPhoto || pending}
                  onClick={() => photoInputRef.current?.click()}
                  aria-label="Upload group photo"
                  className="grid size-12 place-items-center overflow-hidden rounded-full border border-border/60 bg-surface/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  {uploadingPhoto ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : groupAvatarUrl ? (
                    <Image
                      src={groupAvatarUrl}
                      alt=""
                      width={48}
                      height={48}
                      unoptimized
                      className="size-12 object-cover"
                    />
                  ) : (
                    <Camera className="size-4" />
                  )}
                </button>
                {groupAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => setGroupAvatarUrl(null)}
                    aria-label="Remove group photo"
                    className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
              <Input
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="Group name (required)"
                maxLength={80}
                className="h-10 flex-1 rounded-lg border-border/60 text-s"
              />
            </div>

            {selectedMembers.length > 0 && (
              <div className="flex flex-wrap gap-xs">
                {selectedMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => selectMember(m)}
                    className="inline-flex items-center gap-xs rounded-full border border-border/60 bg-surface/60 px-s py-xs text-xs text-foreground transition-colors hover:bg-muted"
                  >
                    <span>{m.name ?? m.email}</span>
                    <X className="size-3 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              mode === "group" ? "Add staff members…" : "Search people…"
            }
            className="h-10 rounded-lg border-border/60 ps-10 text-s"
          />
        </div>

        <ul className="max-h-64 divide-y divide-border/40 overflow-y-auto -mx-6 px-6">
          {loading && (
            <li className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </li>
          )}
          {!loading && filtered.length === 0 && (
            <li className="py-8 text-center text-s text-muted-foreground">
              {search ? "No one found" : "No team members"}
            </li>
          )}
          {filtered.map((m) => {
            const checked = mode === "group" && selectedIds.includes(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={pending}
                  className="flex w-full items-center gap-3 py-3 text-start transition-colors hover:bg-surface/60 disabled:opacity-50"
                  onClick={() => selectMember(m)}
                >
                  {m.imageUrl ? (
                    <Image
                      src={m.imageUrl}
                      alt=""
                      width={40}
                      height={40}
                      unoptimized
                      className="h-10 w-10 rounded-full object-cover"
                    />
                  ) : (
                    <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/15 text-s font-semibold text-primary">
                      {(m.name ?? m.email).charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-s font-medium">
                      {m.name ?? m.email}
                    </div>
                    {m.name && (
                      <div className="truncate text-xs text-muted-foreground">
                        {m.email}
                      </div>
                    )}
                  </div>
                  {mode === "group" && (
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border transition-colors",
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80",
                      )}
                    >
                      {checked && <Check className="size-3" />}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {mode === "group" && (
          <div className="flex items-center justify-between border-t border-border/60 pt-m">
            <span className="text-xs text-muted-foreground">
              {selectedIds.length === 0
                ? "Select at least 1 member"
                : `${selectedIds.length + 1} members (including you)`}
            </span>
            <Button
              type="button"
              disabled={
                pending ||
                uploadingPhoto ||
                !groupTitle.trim() ||
                selectedIds.length === 0
              }
              onClick={handleCreateGroup}
              className="gap-xs text-s"
            >
              {pending && <Loader2 className="size-4 animate-spin" />}
              <span>Create group</span>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
