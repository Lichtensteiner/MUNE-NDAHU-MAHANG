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
import { formatGabonDateTime, formatNotificationNumber } from '../../utils/formatters';

interface CommunityNotificationsPanelProps {
  onUnreadCountChange?: (count: number) => void;
}

const NOTIF_TYPE_LABELS: Record<string, string> = {
  comment_created: 'Commentaire',
  comment_reply: 'Réponse',
  review_submitted: 'Nouvel avis',
  review_approved: 'Avis approuvé',
  review_rejected: 'Avis refusé',
  system: 'Système',
};

export const CommunityNotificationsPanel: React.FC<CommunityNotificationsPanelProps> = ({
  onUnreadCountChange,
}) => {
  const [items, setItems] = useState<CommunityUserNotification[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchMyCommunityNotifications(40);
    setItems(res.items);
    setMigrationPending(res.migrationPending);
    const unread = res.items.filter((n) => !n.is_read).length;
    onUnreadCountChange?.(unread);
  }, [onUnreadCountChange]);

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
          <h3 className="text-base font-serif font-semibold inline-flex items-center gap-2 text-[#111411] dark:text-[#F8F6F0]">
            <Bell className="w-4 h-4 text-[#A68438]" />
            Alertes communautaires ({unreadIds.length} non lue{unreadIds.length > 1 ? 's' : ''})
          </h3>
          <p className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
            Références permanentes, destinataire, type, date et statut de lecture.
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
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[11px] uppercase tracking-wider text-[#78655A] dark:text-[#A8A095]">
                <th className="py-2 pr-3">Référence</th>
                <th className="py-2 pr-3">Notification</th>
                <th className="py-2 pr-3 hidden md:table-cell">Destinataire</th>
                <th className="py-2 pr-3 hidden sm:table-cell">Type</th>
                <th className="py-2 pr-3">Statut</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
              {items.map((n) => (
                <tr key={n.id} className="align-top">
                  <td className="py-3 pr-3 whitespace-nowrap font-mono text-[11px] text-[#1B4332] dark:text-[#A68438]">
                    {formatNotificationNumber(n.notification_number)}
                  </td>
                  <td className="py-3 pr-3 min-w-[200px]">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">{n.title}</p>
                    <p className="text-[#5C4033] dark:text-[#D5CFC2] mt-0.5">{n.body}</p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] mt-1">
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
                  </td>
                  <td className="py-3 pr-3 hidden md:table-cell whitespace-nowrap text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                    {n.recipient_role === 'administrator'
                      ? 'Administrateurs'
                      : n.recipient_role === 'spiritual_responsible'
                      ? 'Direction spirituelle'
                      : 'Compte ciblé'}
                  </td>
                  <td className="py-3 pr-3 hidden sm:table-cell whitespace-nowrap text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                    {NOTIF_TYPE_LABELS[n.notification_type] ?? n.notification_type}
                  </td>
                  <td className="py-3 pr-3 whitespace-nowrap">
                    {n.is_read ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A]">
                        Lue
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] border border-[#A68438]/40 bg-[#A68438]/15 text-[#876926] dark:text-[#E7CB82] font-medium">
                        Non lue
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-right whitespace-nowrap">
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => void markCommunityNotificationRead(n.id).then(() => load())}
                        className="px-2.5 py-1 text-[11px] rounded border border-[#1B4332]/30 text-[#1B4332] dark:text-[#E8DFC8] hover:bg-[#1B4332]/10 cursor-pointer"
                      >
                        Marquer lu
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
