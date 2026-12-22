import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckSquare,
  Edit3,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  createAdminTask,
  deleteAdminTask,
  updateAdminTask,
  updateAdminTaskStatus,
} from '../../services/platformService';
import type { AdminMemberSummary, AdminTask, AdminTaskStatus } from '../../types/domain';
import { formatGabonDateTime, formatTaskNumber } from '../../utils/formatters';

interface AdminTasksPanelProps {
  currentUserId: string;
  tasks: AdminTask[];
  members: AdminMemberSummary[];
  tableReady: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

const STATUS_META: Record<AdminTaskStatus, { label: string; className: string }> = {
  todo: {
    label: 'À faire',
    className: 'bg-[#F8F6F0] text-[#5C4033] border-[#DFDAD0] dark:bg-[#1E251F] dark:text-[#D5CFC2] dark:border-[#2C3F33]',
  },
  in_progress: {
    label: 'En cours',
    className: 'bg-[#1B4332]/10 text-[#1B4332] border-[#1B4332]/30 dark:bg-[#1B4332]/30 dark:text-[#E8DFC8] dark:border-[#A68438]/40',
  },
  waiting: {
    label: 'En attente',
    className: 'bg-[#A68438]/15 text-[#876926] border-[#A68438]/40 dark:bg-[#A68438]/20 dark:text-[#E7CB82]',
  },
  done: {
    label: 'Terminée',
    className: 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]',
  },
  cancelled: {
    label: 'Annulée',
    className: 'bg-[#8B261D]/10 text-[#8B261D] border-[#8B261D]/30 dark:text-[#FCA5A5]',
  },
};

const PRIORITY_META: Record<AdminTask['priority'], { label: string; className: string }> = {
  low: { label: 'Basse', className: 'text-[#5C4033] dark:text-[#D5CFC2]' },
  normal: { label: 'Normale', className: 'text-[#1B4332] dark:text-[#E8DFC8]' },
  high: { label: 'Haute', className: 'text-[#8B261D] dark:text-[#FCA5A5] font-semibold' },
};

export const AdminTasksPanel: React.FC<AdminTasksPanelProps> = ({
  currentUserId,
  tasks,
  members,
  tableReady,
  onRefresh,
  onFeedback,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AdminTaskStatus>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Formulaire création
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<AdminTask['priority']>('normal');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueAt, setDueAt] = useState('');

  // Édition
  const [editingTask, setEditingTask] = useState<AdminTask | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState<AdminTask['priority']>('normal');
  const [editStatus, setEditStatus] = useState<AdminTaskStatus>('todo');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [editDueAt, setEditDueAt] = useState('');

  // Suppression confirmée
  const [confirmDeleteTask, setConfirmDeleteTask] = useState<AdminTask | null>(null);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.profile.id, m.profile.full_name || m.profile.email || 'Membre');
    }
    return map;
  }, [members]);

  const assignableMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.roles.includes('administrator') ||
          m.roles.includes('spiritual_responsible') ||
          m.roles.includes('editor')
      ),
    [members]
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      const numLabel = formatTaskNumber(t.task_number).toLowerCase();
      const assigneeName = t.assigned_to ? (memberNameMap.get(t.assigned_to) ?? '').toLowerCase() : '';
      return (
        t.title.toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q) ||
        numLabel.includes(q) ||
        assigneeName.includes(q)
      );
    });
  }, [memberNameMap, search, statusFilter, tasks]);

  const pendingCount = useMemo(
    () => tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled').length,
    [tasks]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('create');
    onFeedback(null);
    try {
      await createAdminTask({
        createdBy: currentUserId,
        title,
        description,
        priority,
        assignedTo: assignedTo || null,
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
      });
      setTitle('');
      setDescription('');
      setPriority('normal');
      setAssignedTo('');
      setDueAt('');
      await onRefresh();
      onFeedback({ type: 'ok', text: 'Tâche créée et enregistrée dans Supabase.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de créer la tâche.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const openEdit = (task: AdminTask) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDescription(task.description ?? '');
    setEditPriority(task.priority);
    setEditStatus(task.status);
    setEditAssignedTo(task.assigned_to ?? '');
    setEditDueAt(task.due_at ? task.due_at.slice(0, 10) : '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    setBusyKey(`edit:${editingTask.id}`);
    onFeedback(null);
    try {
      await updateAdminTask(editingTask.id, {
        title: editTitle,
        description: editDescription || null,
        priority: editPriority,
        status: editStatus,
        assigned_to: editAssignedTo || null,
        due_at: editDueAt ? new Date(editDueAt).toISOString() : null,
      });
      setEditingTask(null);
      await onRefresh();
      onFeedback({ type: 'ok', text: 'Tâche mise à jour.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de modifier la tâche.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickStatus = async (taskId: string, status: AdminTaskStatus) => {
    setBusyKey(`status:${taskId}`);
    try {
      await updateAdminTaskStatus(taskId, status);
      await onRefresh();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors du changement de statut.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTask) return;
    setBusyKey(`del:${confirmDeleteTask.id}`);
    try {
      await deleteAdminTask(confirmDeleteTask.id);
      setConfirmDeleteTask(null);
      await onRefresh();
      onFeedback({ type: 'ok', text: 'Tâche supprimée.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de supprimer la tâche.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-semibold flex items-center gap-2 text-[#111411] dark:text-[#F8F6F0]">
            <CheckSquare className="w-5 h-5 text-[#A68438]" />
            Suivi des tâches administratives ({tasks.length})
          </h2>
          <p className="text-[#5C4033] dark:text-[#D5CFC2] mt-0.5">
            {pendingCount} tâche(s) en attente · Références permanentes non réutilisables.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#78655A]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="N°, titre, responsable…"
              className="pl-8 pr-3 py-1.5 w-48 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AdminTaskStatus)}
            className="px-2.5 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          >
            <option value="all">Tous statuts</option>
            <option value="todo">À faire</option>
            <option value="in_progress">En cours</option>
            <option value="waiting">En attente</option>
            <option value="done">Terminée</option>
            <option value="cancelled">Annulée</option>
          </select>
        </div>
      </div>

      {!tableReady && (
        <div className="rounded-lg border border-[#A68438]/40 bg-[#A68438]/10 p-3.5 text-[#5C4033] dark:text-[#F8F6F0] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            La table <span className="font-mono">public.admin_tasks</span> n’est pas encore déployée sur Supabase. Exécutez la migration{' '}
            <span className="font-mono">202612310001_admin_numbering_tasks_and_safe_deletion.sql</span> dans Supabase SQL Editor pour activer ce module.
          </p>
        </div>
      )}

      {/* Création */}
      <form
        onSubmit={handleCreate}
        className="rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5"
      >
        <input
          type="text"
          required
          maxLength={180}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Titre de la tâche…"
          className="md:col-span-4 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
        />
        <input
          type="text"
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Précisions (optionnel)…"
          className="md:col-span-4 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
        />
        <select
          value={assignedTo}
          onChange={(e) => setAssignedTo(e.target.value)}
          className="md:col-span-2 px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
        >
          <option value="">Non assignée</option>
          {assignableMembers.map((m) => (
            <option key={m.profile.id} value={m.profile.id}>
              {m.profile.full_name || m.profile.email}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dueAt}
          onChange={(e) => setDueAt(e.target.value)}
          title="Date limite"
          className="md:col-span-2 px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as AdminTask['priority'])}
          className="md:col-span-3 px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
        >
          <option value="low">Priorité basse</option>
          <option value="normal">Priorité normale</option>
          <option value="high">Priorité haute</option>
        </select>
        <button
          type="submit"
          disabled={busyKey === 'create' || !tableReady}
          className="md:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#1B4332] hover:bg-[#153528] text-[#F8F6F0] rounded-md cursor-pointer disabled:opacity-50 font-medium"
        >
          <Plus className="w-3.5 h-3.5 text-[#A68438]" />
          Ajouter la tâche
        </button>
      </form>

      {/* Liste / Tableau responsive */}
      {filteredTasks.length === 0 ? (
        <p className="text-[#5C4033] dark:text-[#D5CFC2] py-6 text-center">
          Aucune tâche ne correspond à ces critères.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[11px] uppercase tracking-wider text-[#78655A] dark:text-[#A8A095]">
                <th className="py-2.5 pr-3">Référence</th>
                <th className="py-2.5 pr-3">Tâche</th>
                <th className="py-2.5 pr-3 hidden md:table-cell">Responsable</th>
                <th className="py-2.5 pr-3 hidden lg:table-cell">Dates</th>
                <th className="py-2.5 pr-3">Priorité</th>
                <th className="py-2.5 pr-3">Statut</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
              {filteredTasks.map((task) => {
                const stMeta = STATUS_META[task.status] ?? STATUS_META.todo;
                const prMeta = PRIORITY_META[task.priority] ?? PRIORITY_META.normal;
                return (
                  <tr key={task.id} className="align-top">
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span className="font-mono text-[11px] font-medium text-[#1B4332] dark:text-[#A68438]">
                        {formatTaskNumber(task.task_number)}
                      </span>
                    </td>
                    <td className="py-3 pr-3 min-w-[180px]">
                      <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">{task.title}</p>
                      {task.description && (
                        <p className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2] mt-0.5 line-clamp-2">
                          {task.description}
                        </p>
                      )}
                      <div className="md:hidden mt-1 text-[10px] text-[#78655A] flex flex-wrap gap-2">
                        <span>{task.assigned_to ? memberNameMap.get(task.assigned_to) ?? 'Assignée' : 'Non assignée'}</span>
                        {task.due_at && <span>Échéance : {new Date(task.due_at).toLocaleDateString('fr-FR')}</span>}
                      </div>
                    </td>
                    <td className="py-3 pr-3 hidden md:table-cell whitespace-nowrap text-[#5C4033] dark:text-[#D5CFC2]">
                      <span className="inline-flex items-center gap-1">
                        <User className="w-3 h-3 text-[#A68438]" />
                        {task.assigned_to ? memberNameMap.get(task.assigned_to) ?? 'Membre' : 'Non assignée'}
                      </span>
                    </td>
                    <td className="py-3 pr-3 hidden lg:table-cell whitespace-nowrap text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                      <div>Créée : {formatGabonDateTime(task.created_at)}</div>
                      {task.due_at && (
                        <div className="inline-flex items-center gap-1 text-[#1B4332] dark:text-[#A68438] mt-0.5">
                          <Calendar className="w-3 h-3" />
                          Limite : {new Date(task.due_at).toLocaleDateString('fr-FR')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span className={prMeta.className}>{prMeta.label}</span>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <select
                        value={task.status}
                        disabled={busyKey === `status:${task.id}`}
                        onChange={(e) => void handleQuickStatus(task.id, e.target.value as AdminTaskStatus)}
                        className={`px-2 py-1 text-[11px] rounded-md border font-medium cursor-pointer ${stMeta.className}`}
                      >
                        <option value="todo">À faire</option>
                        <option value="in_progress">En cours</option>
                        <option value="waiting">En attente</option>
                        <option value="done">Terminée</option>
                        <option value="cancelled">Annulée</option>
                      </select>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(task)}
                          title="Modifier la tâche"
                          className="p-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTask(task)}
                          title="Supprimer la tâche"
                          className="p-1.5 rounded border border-[#8B261D]/30 hover:bg-[#8B261D]/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#8B261D] dark:text-[#FCA5A5]" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modale d'édition */}
      {editingTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-xl overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#F8F6F0] dark:bg-[#101410] border-b border-[#EFECE4] dark:border-[#2C3F33] flex items-center justify-between">
              <h3 className="font-serif font-semibold text-base text-[#111411] dark:text-[#F8F6F0]">
                Modifier {formatTaskNumber(editingTask.task_number)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="p-1 rounded hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Titre</label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Description</label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Responsable</label>
                  <select
                    value={editAssignedTo}
                    onChange={(e) => setEditAssignedTo(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                  >
                    <option value="">Non assignée</option>
                    {assignableMembers.map((m) => (
                      <option key={m.profile.id} value={m.profile.id}>
                        {m.profile.full_name || m.profile.email}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Date limite</label>
                  <input
                    type="date"
                    value={editDueAt}
                    onChange={(e) => setEditDueAt(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Priorité</label>
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as AdminTask['priority'])}
                    className="w-full px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                  >
                    <option value="low">Basse</option>
                    <option value="normal">Normale</option>
                    <option value="high">Haute</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Statut</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as AdminTaskStatus)}
                    className="w-full px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                  >
                    <option value="todo">À faire</option>
                    <option value="in_progress">En cours</option>
                    <option value="waiting">En attente</option>
                    <option value="done">Terminée</option>
                    <option value="cancelled">Annulée</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-[#F8F6F0] dark:bg-[#101410] border-t border-[#EFECE4] dark:border-[#2C3F33] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="px-3.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={busyKey === `edit:${editingTask.id}`}
                className="px-4 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modale confirmation suppression */}
      {confirmDeleteTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4 shadow-xl">
            <h3 className="font-serif font-semibold text-base text-[#111411] dark:text-[#F8F6F0]">
              Supprimer {formatTaskNumber(confirmDeleteTask.task_number)} ?
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
              La tâche <strong>« {confirmDeleteTask.title} »</strong> sera supprimée. Son numéro ne sera jamais réattribué.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTask(null)}
                className="px-3.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyKey === `del:${confirmDeleteTask.id}`}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-1.5 rounded-md bg-[#8B261D] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
              >
                Confirmer la suppression
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
