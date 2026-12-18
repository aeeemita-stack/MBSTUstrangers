import { useState } from 'react';
import { Check, Pencil, Trash2, Users, X } from 'lucide-react';
import type { SavedFriend } from '../types/chat';

interface FriendsDrawerProps {
  open: boolean;
  friends: SavedFriend[];
  onlineTokens: Set<string>;
  onClose: () => void;
  onReconnect: (friend: SavedFriend) => void;
  onRename: (token: string, alias: string) => void;
  onRemove: (token: string) => void;
}

export function FriendsDrawer({
  open,
  friends,
  onlineTokens,
  onClose,
  onReconnect,
  onRename,
  onRemove,
}: FriendsDrawerProps) {
  const [editingToken, setEditingToken] = useState<string | null>(null);
  const [draftAlias, setDraftAlias] = useState('');

  if (!open) return null;

  const startEdit = (friend: SavedFriend) => {
    setEditingToken(friend.token);
    setDraftAlias(friend.alias);
  };

  const commitEdit = (token: string) => {
    if (draftAlias.trim()) {
      onRename(token, draftAlias.trim());
    }
    setEditingToken(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Friends"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border max-h-[85dvh] flex flex-col theme-surface-elevated">
        <div
          className="sm:hidden w-10 h-1.5 rounded-full mx-auto mt-3"
          style={{ backgroundColor: 'var(--border-strong)' }}
        />

        <div
          className="px-5 py-4 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2
              className="text-base font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Saved Friends
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center theme-btn-ghost"
            aria-label="Close friends panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {friends.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <p
                className="text-sm font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                No saved friends yet
              </p>
              <p
                className="text-xs max-w-xs mx-auto leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                Chat with an MBSTU stranger until both of you send 10 messages to unlock a local
                reconnection token.
              </p>
            </div>
          ) : (
            <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {friends.map((friend) => {
                const isOnline = onlineTokens.has(friend.token);
                const isEditing = editingToken === friend.token;

                return (
                  <li
                    key={friend.token}
                    className="py-3.5 first:pt-0 last:pb-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={draftAlias}
                              onChange={(e) => setDraftAlias(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitEdit(friend.token);
                                if (e.key === 'Escape') setEditingToken(null);
                              }}
                              maxLength={40}
                              autoFocus
                              className="w-full px-2.5 py-1.5 text-sm rounded-xl border theme-input"
                            />
                            <button
                              type="button"
                              onClick={() => commitEdit(friend.token)}
                              className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center theme-btn-primary"
                              aria-label="Save nickname"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <p
                              className="text-sm font-medium truncate"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {friend.alias}
                            </p>
                            <p
                              className="text-xs mt-0.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <span>{friend.faculty}</span>
                              <span aria-hidden="true"> · </span>
                              <span
                                className={isOnline ? 'font-medium' : ''}
                                style={{
                                  color: isOnline ? 'var(--accent)' : 'var(--text-muted)',
                                }}
                              >
                                {isOnline ? 'Online' : 'Offline'}
                              </span>
                            </p>
                          </>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(friend)}
                            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center theme-btn-ghost"
                            aria-label={`Rename ${friend.alias}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemove(friend.token)}
                            className="min-h-[40px] min-w-[40px] rounded-xl text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors"
                            aria-label={`Remove ${friend.alias}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onReconnect(friend);
                            }}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap theme-btn-primary"
                          >
                            Reconnect
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div
          className="px-5 py-3.5 border-t text-xs"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          Tokens live only in this browser&apos;s local storage. Clearing browser data removes them.
        </div>
      </div>
    </div>
  );
}
