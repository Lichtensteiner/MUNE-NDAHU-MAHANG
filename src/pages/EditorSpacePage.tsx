import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  FileEdit,
  Image as ImageIcon,
  LayoutDashboard,
  MessageCircle,
  Plus,
  Save,
  User,
} from 'lucide-react';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import { useAuth } from '../contexts/AuthContext';
import { fetchEditorWorkspace, saveSiteContent } from '../services/adminService';
import { fetchUnreadChatCount } from '../services/messagingService';
import type {
  ContentCategory,
  EditorialValidationStatus,
  MediaItem,
  SiteContentItem,
  TempleEvent,
} from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';

type EditorTab = 'dashboard' | 'contents' | 'events' | 'media' | 'messages' | 'notifications' | 'profile';

export const EditorSpacePage: React.FC = () => {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<EditorTab>('dashboard');
  const [contents, setContents] = useState<SiteContentItem[]>([]);
  const [events, setEvents] = useState<TempleEvent[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);

  const [category, setCategory] = useState<ContentCategory>('news');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<EditorialValidationStatus>('pending_validation');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [ws, unread] = await Promise.all([
      fetchEditorWorkspace(),
      user ? fetchUnreadChatCount(user.id).catch(() => 0) : Promise.resolve(0),
    ]);
    setContents(ws.contents);
    setEvents(ws.events);
    setMedia(ws.media);
    setUnreadChat(unread);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!user) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await saveSiteContent(
        user.id,
        { category, title, subtitle, body, status },
        editingId ?? undefined
      );
      setEditingId(null);
      setTitle('');
      setSubtitle('');
      setBody('');
      await load();
      setFeedback('Contenu éditorial enregistré (brouillon ou soumis à la direction).');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur d’enregistrement.');
    }
  };

  const navItems: Array<{ id: EditorTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'contents', label: 'Publications', icon: <FileEdit className="w-4 h-4" /> },
    { id: 'events', label: 'Événements', icon: <Calendar className="w-4 h-4" /> },
    { id: 'media', label: 'Médiathèque', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-4 h-4" />, badge: unreadChat },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" /> },
    { id: 'profile', label: 'Mon profil', icon: <User className="w-4 h-4" /> },
  ];

  const draftsCount = contents.filter((c) => c.status === 'draft').length;
  const pendingCount = contents.filter((c) => c.status === 'pending_validation').length;
  const publishedCount = contents.filter((c) => c.status === 'published').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6">
      <section className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-2xl p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#A68438] flex items-center gap-1.5">
            <FileEdit className="w-3.5 h-3.5" />
            Espace Éditeur · MUNE NDAHU MAHANG (C.I.T.R.A.B.)
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold">
            Rédaction, événements et médiathèque
          </h1>
          <p className="text-xs text-[#F8F6F0]/75">
            {profile?.full_name || profile?.email || user.email} · Sans accès à la gestion des rôles,
            aux paramètres de sécurité ni aux dossiers patients.
          </p>
        </div>
        <SpaceSwitcher variant="dark" />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3 space-y-1.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/50'
                  : 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] hover:border-[#A68438]/50'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                {item.icon}
                {item.label}
              </span>
              {item.badge ? (
                <span className="px-1.5 py-0.5 rounded-full bg-[#A68438] text-[#111411] text-[10px] font-bold">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </aside>

        <main className="lg:col-span-9 space-y-5 text-xs">
          {feedback && (
            <div className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#1B4332]/40 text-[#1B4332] dark:text-[#C9E4D3]">
              {feedback}
            </div>
          )}

          {tab === 'dashboard' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Brouillons', value: draftsCount },
                  { label: 'En validation', value: pendingCount },
                  { label: 'Publiés', value: publishedCount },
                  { label: 'Médias', value: media.length },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4"
                  >
                    <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2]">{kpi.label}</p>
                    <p className="text-2xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] mt-1 tabular-nums">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>
              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-2">
                <h2 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Périmètre éditorial cloisonné
                </h2>
                <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                  Votre rôle <strong>Éditeur</strong> vous permet de rédiger des brouillons, gérer
                  les médias et préparer les événements. La publication finale, la gestion des
                  comptes, des rôles et des paramètres de sécurité relèvent exclusivement de la
                  direction (Responsable spirituel ou Administrateur).
                </p>
              </div>
            </div>
          )}

          {tab === 'contents' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <form
                onSubmit={handleSave}
                className="xl:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-3"
              >
                <h2 className="text-lg font-serif font-semibold">
                  {editingId ? 'Modifier le brouillon' : 'Nouvelle publication'}
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ContentCategory)}
                    className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg bg-[#F8F6F0] dark:bg-[#111411]"
                  >
                    <option value="news">Actualité</option>
                    <option value="announcement">Annonce</option>
                    <option value="publication">Publication</option>
                    <option value="faq">FAQ</option>
                  </select>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as EditorialValidationStatus)}
                    className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg bg-[#F8F6F0] dark:bg-[#111411]"
                  >
                    <option value="draft">Brouillon</option>
                    <option value="pending_validation">Soumettre à la direction</option>
                  </select>
                </div>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Titre…"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg bg-[#F8F6F0] dark:bg-[#111411]"
                />
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Sous-titre (optionnel)"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg bg-[#F8F6F0] dark:bg-[#111411]"
                />
                <textarea
                  rows={5}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Contenu rédactionnel…"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg bg-[#F8F6F0] dark:bg-[#111411]"
                />
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#1B4332] text-[#F8F6F0] rounded-lg font-medium cursor-pointer"
                >
                  {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  Enregistrer
                </button>
              </form>

              <div className="xl:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-2">
                <h2 className="text-lg font-serif font-semibold">Contenus ({contents.length})</h2>
                <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                  {contents.map((item) => (
                    <div key={item.id} className="py-3 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] text-[#78655A]">
                          {item.category} · {item.status}
                        </p>
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">{item.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setCategory(item.category);
                          setTitle(item.title);
                          setSubtitle(item.subtitle ?? '');
                          setBody(item.body);
                          setStatus(item.status === 'published' ? 'pending_validation' : item.status);
                        }}
                        className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md cursor-pointer"
                      >
                        Éditer
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'events' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-3">
              <h2 className="text-lg font-serif font-semibold">Événements ({events.length})</h2>
              {events.length === 0 ? (
                <p className="text-[#78655A]">Aucun événement enregistré.</p>
              ) : (
                events.map((ev) => (
                  <div key={ev.id} className="py-2.5 border-b border-[#EFECE4] dark:border-[#253B2F]">
                    <p className="font-semibold">{ev.title}</p>
                    <p className="text-[11px] text-[#78655A]">
                      {formatGabonDateTime(ev.event_date)} · {ev.location} · {ev.status}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'media' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-3">
              <h2 className="text-lg font-serif font-semibold">Médiathèque ({media.length})</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {media.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] space-y-1"
                  >
                    <p className="font-semibold truncate">{m.title}</p>
                    <p className="text-[11px] text-[#78655A]">
                      {m.media_type} · {m.status}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'messages' && <MessagingWorkspace />}

          {tab === 'notifications' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-2">
              <h2 className="text-lg font-serif font-semibold">Notifications éditoriales</h2>
              <p className="text-[#78655A]">
                {pendingCount > 0
                  ? `${pendingCount} publication(s) en attente de validation par la direction.`
                  : 'Aucune notification éditoriale en attente.'}
              </p>
            </div>
          )}

          {tab === 'profile' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-2">
              <h2 className="text-lg font-serif font-semibold">Profil Éditeur</h2>
              <p><strong>Nom :</strong> {profile?.full_name || '—'}</p>
              <p><strong>E-mail :</strong> {profile?.email || user.email}</p>
              <p><strong>Statut :</strong> {profile?.account_status || 'active'}</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
