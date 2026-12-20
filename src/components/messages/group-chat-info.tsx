"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Camera,
  Check,
  Loader2,
  Pencil,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  addGroupChatMembers,
  getGroupChatDetails,
  removeGroupChatMember,
  setGroupChatArchived,
  updateGroupConversation,
  type GroupChatDetails,
} from "@/actions/group-chat";

export function GroupChatInfoPanel({
  conversationId,
  currentMemberId,
  onUpdated,
}: {
  conversationId: string;
  currentMemberId: string;
  onUpdated?: () => void;
}) {
  const router = useRouter();
  const [details, setDetails] = useState<GroupChatDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [addSearch, setAddSearch] = useState("");
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [pending, startTransition] = useTransition();
  const photoInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await getGroupChatDetails(conversationId);
    if (res.ok) {
      setDetails(res.data);
      setTitleDraft(res.data.title);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }, [conversationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredAddable = useMemo(() => {
    if (!details) return [];
    const q = addSearch.trim().toLowerCase();
    if (!q) return details.addableStaff;
    return details.addableStaff.filter(
      (m) =>
        m.name?.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q),
    );
  }, [details, addSearch]);

  const refreshAll = useCallback(() => {
    void load();
    onUpdated?.();
    router.refresh();
  }, [load, onUpdated, router]);

  function saveTitle() {
    if (!details) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === details.title) {
      setEditingTitle(false);
      setTitleDraft(details.title);
      return;
    }
    startTransition(async () => {
      setError(null);
      const res = await updateGroupConversation({
        conversationId,
        title: trimmed,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setEditingTitle(false);
      refreshAll();
    });
  }

  async function handlePhotoSelected(file: File | undefined) {
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const uploadRes = await fetch("/api/upload", { method: "POST", body: form });
      const body = (await uploadRes.json()) as { url?: string; error?: string };
      if (!uploadRes.ok || !body.url) {
        throw new Error(body.error || "Photo upload failed");
      }
      const res = await updateGroupConversation({
        conversationId,
        avatarUrl: body.url,
      });
      if (!res.ok) throw new Error(res.error);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Photo upload failed");
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  }

  function removePhoto() {
    startTransition(async () => {
      setError(null);
      const res = await updateGroupConversation({
        conversationId,
        avatarUrl: null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      refreshAll();
    });
  }

  function addMember(userId: string) {
    startTransition(async () => {
      setError(null);
      const res = await addGroupChatMembers({
        conversationId,
        memberIds: [userId],
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      refreshAll();
    });
  }

  function removeMember(userId: string) {
    startTransition(async () => {
      setError(null);
      const res = await removeGroupChatMember({
        conversationId,
        userId,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (userId === currentMemberId) {
        router.push("/dashboard/messages");
        router.refresh();
        return;
      }
      refreshAll();
    });
  }

  function toggleArchive() {
    if (!details) return;
    startTransition(async () => {
      setError(null);
      const res = await setGroupChatArchived({
        conversationId,
        archived: !details.archivedAt,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      refreshAll();
    });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!details) {
    return (
      <div className="p-l text-center text-s text-muted-foreground">
        {error ?? "Group not found"}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-l p-m">
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-m py-s text-s text-destructive">
          {error}
        </div>
      )}

      {/* Group identity */}
      <div className="flex flex-col items-center gap-m rounded-xl border border-border/60 bg-surface/40 p-l text-center">
        <div className="relative">
          {details.avatarUrl ? (
            <Image
              src={details.avatarUrl}
              alt=""
              width={72}
              height={72}
              unoptimized
              className="h-18 w-18 rounded-full object-cover"
            />
          ) : (
            <div className="grid h-18 w-18 place-items-center rounded-full bg-primary/15 text-m font-semibold text-primary">
              {details.title.charAt(0).toUpperCase()}
            </div>
          )}
          {details.canManage && (
            <>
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
                aria-label="Change group photo"
                className="app-touch-target absolute -bottom-1 -right-1 grid size-8 place-items-center rounded-full border border-border bg-card text-foreground shadow-sm transition-colors hover:bg-muted disabled:opacity-50"
              >
                {uploadingPhoto ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Camera className="size-3.5" />
                )}
              </button>
            </>
          )}
        </div>

        {details.canManage && details.avatarUrl && (
          <button
            type="button"
            disabled={pending || uploadingPhoto}
            onClick={removePhoto}
            className="text-xs text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
          >
            Remove photo
          </button>
        )}

        {editingTitle ? (
          <form
            className="flex w-full items-center gap-s"
            onSubmit={(e) => {
              e.preventDefault();
              saveTitle();
            }}
          >
            <Input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              maxLength={80}
              autoFocus
              className="h-9 flex-1 text-s"
            />
            <Button type="submit" size="sm" disabled={pending || !titleDraft.trim()}>
              <Check className="size-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditingTitle(false);
                setTitleDraft(details.title);
              }}
            >
              <X className="size-4" />
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-s">
            <h3 className="text-m font-semibold text-foreground">{details.title}</h3>
            {details.canManage && (
              <button
                type="button"
                onClick={() => setEditingTitle(true)}
                aria-label="Rename group"
                className="app-touch-target grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Pencil className="size-3.5" />
              </button>
            )}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          {details.members.length} {details.members.length === 1 ? "member" : "members"}
          {details.archivedAt ? " · Archived" : ""}
        </p>
      </div>

      {/* Members */}
      <div className="flex flex-col gap-s">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Members ({details.members.length})
          </span>
          {details.canManage && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowAddPicker((prev) => !prev)}
              className="h-8 gap-xs text-xs"
            >
              <UserPlus className="size-3.5" />
              <span>{showAddPicker ? "Done" : "Add people"}</span>
            </Button>
          )}
        </div>

        {details.canManage && showAddPicker && (
          <div className="flex flex-col gap-s rounded-xl border border-border/60 bg-surface/40 p-m">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder="Search staff to add…"
                className="h-9 ps-9 text-s"
              />
            </div>
            <ul className="max-h-48 divide-y divide-border/40 overflow-y-auto">
              {filteredAddable.length === 0 ? (
                <li className="py-m text-center text-xs text-muted-foreground">
                  {addSearch ? "No matching staff" : "Everyone is already in this group"}
                </li>
              ) : (
                filteredAddable.map((person) => (
                  <li key={person.id} className="flex items-center gap-s py-s">
                    {person.imageUrl ? (
                      <Image
                        src={person.imageUrl}
                        alt=""
                        width={32}
                        height={32}
                        unoptimized
                        className="size-8 rounded-full object-cover"
                      />
                    ) : (
                      <div className="grid size-8 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                        {(person.name ?? person.email).charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-s font-medium">
                        {person.name ?? person.email}
                      </div>
                      {person.name && (
                        <div className="truncate text-xs text-muted-foreground">
                          {person.email}
                        </div>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => addMember(person.id)}
                      className="h-7 px-s text-xs"
                    >
                      Add
                    </Button>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}

        <ul className="divide-y divide-border/40 rounded-xl border border-border/60 bg-card">
          {details.members.map((member) => (
            <li key={member.id} className="flex items-center gap-m px-m py-s">
              {member.imageUrl ? (
                <Image
                  src={member.imageUrl}
                  alt=""
                  width={36}
                  height={36}
                  unoptimized
                  className="size-9 rounded-full object-cover"
                />
              ) : (
                <div className="grid size-9 place-items-center rounded-full bg-primary/15 text-s font-semibold text-primary">
                  {(member.name ?? member.email).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-s font-medium">
                  {member.name ?? member.email}
                  {member.id === currentMemberId ? " (You)" : ""}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {member.systemRole === "ADMIN" ? "Admin" : member.email}
                </div>
              </div>
              {details.canManage && details.members.length > 1 && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => removeMember(member.id)}
                  aria-label={`Remove ${member.name ?? member.email}`}
                  className="app-touch-target grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive disabled:opacity-50"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Archive / Unarchive */}
      {details.canManage && (
        <div className="border-t border-border/60 pt-m">
          <Button
            type="button"
            variant={details.archivedAt ? "outline" : "destructive"}
            disabled={pending}
            onClick={toggleArchive}
            className="w-full gap-s text-s"
          >
            {details.archivedAt ? (
              <>
                <ArchiveRestore className="size-4" />
                <span>Unarchive group</span>
              </>
            ) : (
              <>
                <Archive className="size-4" />
                <span>Archive group</span>
              </>
            )}
          </Button>
          <p className="mt-s text-center text-xs text-muted-foreground">
            {details.archivedAt
              ? "Unarchiving lets members send messages in this group again."
              : "Archived groups become read-only and move to Inactive. History is preserved."}
          </p>
        </div>
      )}
    </div>
  );
}
