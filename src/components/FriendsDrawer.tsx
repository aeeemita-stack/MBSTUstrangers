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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Friends"
    >
      <div className="w-full sm:max-w-md bg-white dark:bg-[#131c26] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl max-h-[85dvh] flex flex-col">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3" />

        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Saved Friends
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close friends panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {friends.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No saved friends yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                Chat with an MBSTU stranger until both of you send 10 messages to unlock a local
                reconnection token.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {friends.map((friend) => {
                const isOnline = onlineTokens.has(friend.token);
                const isEditing = editingToken === friend.token;

                return (
                  <li key={friend.token} className="py-3.5 first:pt-0 last:pb-0">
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
                              className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                            <button
                              type="button"
                              onClick={() => commitEdit(friend.token)}
                              className="min-h-[36px] min-w-[36px] rounded-lg bg-teal-600 text-white flex items-center justify-center"
                              aria-label="Save nickname"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {friend.alias}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              <span>{friend.faculty}</span>
                              <span aria-hidden="true"> · </span>
                              <span
                                className={
                                  isOnline
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-slate-400 dark:text-slate-500'
                                }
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
                            className="min-h-[40px] min-w-[40px] rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                            aria-label={`Rename ${friend.alias}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemove(friend.token)}
                            className="min-h-[40px] min-w-[40px] rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center"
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
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap"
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

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          Tokens live only in this browser&apos;s local storage. Clearing browser data removes them.
        </div>
      </div>
    </div>
  );
}
