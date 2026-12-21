import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  fetchMyCommunityNotifications,
  markAllCommunityNotificationsRead,
  markCommunityNotificationRead,
} from '../../services/communityService';
import { supabase } from '../../services/supabaseClient';
import type { CommunityUserNotification } from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

export const CommunityNotificationsPanel: React.FC = () => {
  const [items, setItems] = useState<CommunityUserNotification[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchMyCommunityNotifications(25);
    setItems(res.items);
    setMigrationPending(res.migrationPending);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('admin-community-notifications')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_notifications' },
        () => {
          void load();
        }
      )
      .subscribe();
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [load]);

  if (migrationPending) return null;

  const unreadIds = items.filter((n) => !n.is_read).map((n) => n.id);

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-base font-serif font-semibold inline-flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#A68438]" />
            Alertes communautaires ({unreadIds.length} non lue{unreadIds.length > 1 ? 's' : ''})
          </h3>
          <p className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
            Nouveaux commentaires, réponses et avis soumis à modération (sans exposition d’e-mail).
          </p>
        </div>
        {unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => void markAllCommunityNotificationsRead(unreadIds).then(() => load())}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#1B4332]" />
            Tout marquer lu
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-[#78655A]">
          Aucune alerte communautaire reçue pour le moment.
        </p>
      ) : (
        <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F] text-xs">
          {items.map((n) => (
            <div key={n.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  {n.title}{' '}
                  {!n.is_read && <span className="text-[#A68438]">· Nouveau</span>}
                </p>
                <p className="text-[#5C4033] dark:text-[#D5CFC2]">{n.body}</p>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="text-[#78655A] tabular-nums">
                    {formatGabonDateTime(n.created_at)}
                  </span>
                  {n.target_url && n.target_url.startsWith('/') && (
                    <Link
                      to={n.target_url}
                      className="inline-flex items-center gap-1 text-[#1B4332] dark:text-[#A68438] hover:underline"
                    >
                      Ouvrir <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              </div>
              {!n.is_read && (
                <button
                  type="button"
                  onClick={() => void markCommunityNotificationRead(n.id).then(() => load())}
                  className="px-2.5 py-1 text-[11px] rounded border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer shrink-0"
                >
                  Marquer lu
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
