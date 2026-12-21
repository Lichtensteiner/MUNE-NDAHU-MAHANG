import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Plus, Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchAdminWorkspace, saveSiteContent } from '../services/adminService';
import type { ContentCategory, EditorialValidationStatus, SiteContentItem } from '../types/domain';

export const EditorSpacePage: React.FC = () => {
  const { user, profile } = useAuth();
  const [contents, setContents] = useState<SiteContentItem[]>([]);
  const [category, setCategory] = useState<ContentCategory>('news');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<EditorialValidationStatus>('pending_validation');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    const ws = await fetchAdminWorkspace();
    setContents(ws.contents);
  }, []);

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
      setFeedback('Contenu éditorial enregistré et soumis selon son statut.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur d’enregistrement.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-6">
      <section className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-widest text-[#A68438] flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" />
            Espace Éditeur / Communication · MUNE NDAHU MAHANG (C.I.T.R.A.B.)
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold">
            Rédaction et préparation des publications
          </h1>
          <p className="text-xs text-[#F8F6F0]/75">
            Connecté : {profile?.email ?? user.email} · Sans accès aux dossiers patients ni aux
            paramètres système.
          </p>
        </div>
        <Link
          to="/espace-client?tab=securite"
          className="px-4 py-2 text-xs font-medium border border-[#F8F6F0]/25 rounded-md hover:bg-[#FFFFFF]/10 shrink-0"
        >
          Sécurité &amp; mot de passe
        </Link>
      </section>

      {feedback && (
        <div className="p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#161B16] border border-[#1B4332]/40 text-xs text-[#1B4332] dark:text-[#A68438]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4"
        >
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            {editingId ? 'Modifier le brouillon' : 'Nouvel article / communiqué'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ContentCategory)}
              className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
            >
              <option value="news">Actualité</option>
              <option value="announcement">Annonce</option>
              <option value="publication">Publication</option>
              <option value="faq">FAQ</option>
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as EditorialValidationStatus)}
              className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
            >
              <option value="draft">Brouillon</option>
              <option value="pending_validation">Soumettre à Papa Eli</option>
            </select>
          </div>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre…"
            className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
          />
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Sous-titre (optionnel)"
            className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
          />
          <textarea
            rows={6}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Contenu rédactionnel…"
            className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
          />
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer"
          >
            {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            Enregistrer le contenu
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Contenus éditoriaux ({contents.length})
          </h2>
          {contents.map((item) => (
            <div
              key={item.id}
              className="py-3 border-b border-[#EFECE4] dark:border-[#253B2F] flex items-start justify-between gap-3"
            >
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
                className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded cursor-pointer"
              >
                Éditer
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
