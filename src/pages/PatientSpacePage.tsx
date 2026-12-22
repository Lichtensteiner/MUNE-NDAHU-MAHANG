import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  Calendar,
  ClipboardList,
  FileText,
  Lock,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { PatientOnlineConsultationsPanel } from '../components/patient/PatientOnlineConsultationsPanel';
import { PatientRemindersPanel } from '../components/patient/PatientRemindersPanel';
import { PatientRequestsPanel } from '../components/patient/PatientRequestsPanel';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import { useAuth } from '../contexts/AuthContext';
import {
  createPatientAppointment,
  fetchMyPatientSpace,
  saveOwnPatientRecord,
  sendConfidentialMessage,
  type PatientSpaceDiagnostic,
} from '../services/platformService';
import type {
  AppointmentAvailability,
  AppointmentItem,
  ConsultationMode,
  PatientDocument,
  PatientRecord,
  PrivateMessage,
} from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';

interface PatientSpacePageProps {
  initialView?: 'dashboard' | 'video';
}

export const PatientSpacePage: React.FC<PatientSpacePageProps> = ({
  initialView = 'dashboard',
}) => {
  const { user, profile } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const requestedAppointmentId = searchParams.get('appointment');
  const [selectedVideoAppointmentId, setSelectedVideoAppointmentId] = useState<string | null>(
    requestedAppointmentId
  );
  const [tab, setTab] = useState<'demandes' | 'rappels' | 'dossier' | 'rdv' | 'documents' | 'messages' | 'chat' | 'video'>(() => {
    if (initialView === 'video' || requestedTab === 'consultations' || requestedTab === 'video') {
      return 'video';
    }
    if (requestedTab === 'rappels') return 'rappels';
    if (requestedTab === 'demandes') return 'demandes';
    if (requestedTab === 'rdv') return 'rdv';
    if (requestedTab === 'documents') return 'documents';
    if (requestedTab === 'messages') return 'messages';
    if (requestedTab === 'chat') return 'chat';
    return 'demandes';
  });
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [diagnostic, setDiagnostic] = useState<PatientSpaceDiagnostic>({
    configError: null,
    missingTables: [],
    permissionErrors: [],
    otherErrors: [],
  });
  const [record, setRecord] = useState<PatientRecord | null>(null);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [documents, setDocuments] = useState<PatientDocument[]>([]);
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const [availability, setAvailability] = useState<AppointmentAvailability[]>([]);

  const [isAdult, setIsAdult] = useState(false);
  const [intakeNotes, setIntakeNotes] = useState('');
  const [apptMode, setApptMode] = useState<ConsultationMode>('in_person');
  const [apptDate, setApptDate] = useState('');
  const [motif, setMotif] = useState('');
  const [msgText, setMsgText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetchMyPatientSpace(user.id);
      setRecord(res.record);
      setIsAdult(Boolean(res.record?.is_adult_attested));
      setIntakeNotes(res.record?.intake_notes ?? '');
      setAppointments(res.appointments);
      setDocuments(res.documents);
      setMessages(res.messages);
      setAvailability(res.availability);
      setDiagnostic(res.diagnostic);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!user) return null;

  const isTableUnavailable = (tableName: string): boolean => {
    if (diagnostic.configError) return true;
    if (diagnostic.missingTables.includes(tableName)) return true;
    if (diagnostic.permissionErrors.some((e) => e.table === tableName)) return true;
    return false;
  };

  const hasAnyDiagnostic =
    Boolean(diagnostic.configError) ||
    diagnostic.missingTables.length > 0 ||
    diagnostic.permissionErrors.length > 0 ||
    diagnostic.otherErrors.length > 0;

  const handleSaveDossier = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await saveOwnPatientRecord({
        patientId: user.id,
        isAdultAttested: isAdult,
        intakeNotes,
      });
      await loadData();
      setFeedback({ type: 'success', text: 'Dossier personnel confidentiel enregistré.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Enregistrement impossible.',
      });
    }
  };

  const handleRequestAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await createPatientAppointment({
        patientId: user.id,
        mode: apptMode,
        preferredDate: apptDate || undefined,
        motifSummary: motif,
      });
      setMotif('');
      setApptDate('');
      await loadData();
      setFeedback({
        type: 'success',
        text: 'Demande de rendez-vous transmise au Responsable spirituel.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible d’envoyer la demande.',
      });
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await sendConfidentialMessage({
        patientId: user.id,
        senderId: user.id,
        senderRole: 'patient',
        body: msgText,
      });
      setMsgText('');
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Envoi impossible.',
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-6">
      <section className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-widest text-[#A68438] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Espace Patient Confidentiel · MUNE NDAHU MAHANG (C.I.T.R.A.B.)
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold">
            Accompagnement privé de {profile?.full_name || user.email}
          </h1>
          <p className="text-xs text-[#F8F6F0]/75">
            Accès chiffré RLS strict : votre dossier et vos échanges ne sont visibles que par vous
            et les accompagnants explicitement autorisés (aucun accès automatique pour la direction
            ni l’administration).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <SpaceSwitcher variant="dark" />
          <Link
            to="/espace-membre?tab=securite"
            className="px-4 py-2 text-xs font-medium border border-[#A68438]/40 text-[#F8F6F0] rounded-md hover:bg-[#FFFFFF]/10 shrink-0"
          >
            Sécurité &amp; mot de passe
          </Link>
          <Link
            to="/espace-membre"
            className="px-4 py-2 text-xs font-medium border border-[#F8F6F0]/25 rounded-md hover:bg-[#FFFFFF]/10 shrink-0"
          >
            Mon espace membre
          </Link>
        </div>
      </section>

      {hasAnyDiagnostic && (
        <div className="space-y-2.5 text-xs">
          {diagnostic.configError && (
            <div className="p-4 bg-[#FFF5F5] dark:bg-[#231414] border border-[#9B2C2C]/45 rounded-xl flex items-start justify-between gap-3 text-[#742A2A] dark:text-[#F5B7B1]">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Configuration Supabase requise</p>
                  <p>{diagnostic.configError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-current/30 font-medium shrink-0 cursor-pointer hover:opacity-80"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Vérifier
              </button>
            </div>
          )}

          {diagnostic.missingTables.length > 0 && (
            <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start justify-between gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Tables de l’Espace Patient absentes dans Supabase
                  </p>
                  <p>
                    Les tables suivantes n’ont pas été trouvées dans votre base :{' '}
                    <span className="font-mono">
                      {diagnostic.missingTables.join(', ')}
                    </span>
                    . Exécutez manuellement la migration{' '}
                    <span className="font-mono">202612180001</span> (puis{' '}
                    <span className="font-mono">202612270001</span> pour la confidentialité
                    renforcée à 5 rôles) dans Supabase SQL Editor. L’onglet « Messages »
                    (messagerie instantanée) reste disponible indépendamment.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#A68438]/50 font-medium shrink-0 cursor-pointer hover:bg-[#FFFFFF]/60 dark:hover:bg-[#111411]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Vérifier
              </button>
            </div>
          )}

          {diagnostic.permissionErrors.length > 0 && (
            <div className="p-4 bg-[#FFF5F5] dark:bg-[#231414] border border-[#9B2C2C]/45 rounded-xl flex items-start justify-between gap-3 text-[#742A2A] dark:text-[#F5B7B1]">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Accès refusé par la protection de confidentialité (RLS)
                  </p>
                  <p>
                    Supabase a refusé la lecture sur :{' '}
                    <span className="font-mono">
                      {diagnostic.permissionErrors.map((e) => e.table).join(', ')}
                    </span>
                    . Les politiques RLS restent actives : seul le patient propriétaire (disposant
                    du rôle <span className="font-mono">patient</span>) ou un accompagnant
                    explicitement autorisé peut accéder à ces données.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-current/30 font-medium shrink-0 cursor-pointer hover:opacity-80"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Vérifier
              </button>
            </div>
          )}

          {diagnostic.otherErrors.length > 0 && (
            <div className="p-4 bg-[#FFF5F5] dark:bg-[#231414] border border-[#9B2C2C]/45 rounded-xl flex items-start justify-between gap-3 text-[#742A2A] dark:text-[#F5B7B1]">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Erreur de chargement détectée sur Supabase
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {diagnostic.otherErrors.map((e) => (
                      <li key={`${e.table}-${e.code || e.kind}`}>
                        <span className="font-mono">{e.table}</span>
                        {e.code ? ` (${e.code})` : ''} :{' '}
                        {e.kind === 'auth_expired'
                          ? 'session expirée ou clé API invalide.'
                          : e.kind === 'network'
                            ? 'impossible de joindre Supabase.'
                            : e.message || 'erreur technique.'}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-current/30 font-medium shrink-0 cursor-pointer hover:opacity-80"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Vérifier
              </button>
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'error'
              ? 'bg-[#FFF5F5] dark:bg-[#231414] border-[#9B2C2C]/45 text-[#742A2A] dark:text-[#F5B7B1]'
              : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/40 text-[#1B4332] dark:text-[#A68438]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#DFDAD0] dark:border-[#2C3F33] pb-3 text-xs">
        {[
          { id: 'demandes', label: 'Mes demandes', icon: <ClipboardList className="w-4 h-4" /> },
          { id: 'rappels', label: 'Mes rappels', icon: <BellRing className="w-4 h-4" /> },
          { id: 'video', label: 'Consultation à distance', icon: <Video className="w-4 h-4" /> },
          { id: 'dossier', label: 'Mon dossier & consignes', icon: <ShieldCheck className="w-4 h-4" /> },
          { id: 'rdv', label: `Rendez-vous (${appointments.length})`, icon: <Calendar className="w-4 h-4" /> },
          { id: 'documents', label: `Documents (${documents.length})`, icon: <FileText className="w-4 h-4" /> },
          {
            id: 'chat',
            label: unreadChatCount > 0 ? `Messages (${unreadChatCount})` : 'Messages',
            icon: <MessageCircle className="w-4 h-4" />,
          },
          { id: 'messages', label: `Messagerie privée (${messages.length})`, icon: <MessageSquare className="w-4 h-4" /> },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium cursor-pointer ${
              tab === item.id
                ? 'bg-[#1B4332] text-[#F8F6F0]'
                : 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">Chargement sécurisé…</p>
      ) : (
        <>
          {tab === 'demandes' && (
            <PatientRequestsPanel
              profile={profile}
              appointments={appointments}
              onRefreshParent={loadData}
            />
          )}

          {tab === 'rappels' && (
            <PatientRemindersPanel
              onOpenRemoteConsultation={(apptId) => {
                setSelectedVideoAppointmentId(apptId);
                setTab('video');
              }}
            />
          )}

          {tab === 'dossier' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveDossier}
                className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs"
              >
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Mon dossier personnel (18+)
                </h2>
                <label className="flex items-start gap-2.5 cursor-pointer text-[#5C4033] dark:text-[#C9C2B2]">
                  <input
                    type="checkbox"
                    checked={isAdult}
                    onChange={(e) => setIsAdult(e.target.checked)}
                    className="mt-0.5 accent-[#1B4332]"
                  />
                  <span>J’atteste être majeur(e) (18 ans ou plus).</span>
                </label>
                <div>
                  <label className="block font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                    Éléments préalables personnels (confidentiels)
                  </label>
                  <textarea
                    rows={5}
                    value={intakeNotes}
                    onChange={(e) => setIntakeNotes(e.target.value)}
                    placeholder="Précisez votre démarche ou vos questions pour Papa Eli…"
                    className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isTableUnavailable('patient_records')}
                  className="px-4 py-2.5 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
                >
                  Enregistrer mon dossier
                </button>
              </form>

              <div className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3 text-xs">
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Consignes validées par Papa Eli
                </h2>
                <p className="text-[#5C4033] dark:text-[#C9C2B2] whitespace-pre-line leading-relaxed">
                  {record?.follow_up_instructions ||
                    'Aucune consigne spécifique enregistrée pour le moment.'}
                </p>
                {record?.spiritual_guidance && (
                  <div className="p-3 bg-[#EFECE4] dark:bg-[#111411] rounded-md">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                      Orientation autorisée
                    </p>
                    <p className="mt-1 text-[#5C4033] dark:text-[#C9C2B2]">
                      {record.spiritual_guidance}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'rdv' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
              <form
                onSubmit={handleRequestAppointment}
                className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4"
              >
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Demander un rendez-vous
                </h2>
                <div>
                  <label className="block font-medium mb-1">Mode de consultation</label>
                  <select
                    value={apptMode}
                    onChange={(e) => setApptMode(e.target.value as ConsultationMode)}
                    className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                  >
                    <option value="in_person">En présentiel à Ntoum</option>
                    <option value="remote">À distance (Visioconférence)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Date souhaitée (optionnel)</label>
                  <input
                    type="datetime-local"
                    value={apptDate}
                    onChange={(e) => setApptDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Objet de la demande</label>
                  <textarea
                    required
                    rows={4}
                    value={motif}
                    onChange={(e) => setMotif(e.target.value)}
                    className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isTableUnavailable('appointments')}
                  className="w-full py-2.5 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
                >
                  Envoyer la demande
                </button>
              </form>

              <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Mes demandes et rendez-vous
                </h2>
                {availability.length > 0 && (
                  <p className="text-[#1B4332] dark:text-[#A68438]">
                    {availability.length} créneau(x) ouvert(s) par le responsable spirituel.
                  </p>
                )}
                {appointments.length === 0 ? (
                  <p className="text-[#5C4033] dark:text-[#C9C2B2]">
                    Aucune demande de rendez-vous enregistrée.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                    {appointments.map((a) => (
                      <div key={a.id} className="py-3 space-y-1">
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          {a.consultation_mode === 'remote' ? 'Visioconférence' : 'Présentiel Ntoum'} ·{' '}
                          <span className="text-[#A68438] uppercase">{a.status}</span>
                        </p>
                        <p className="text-[#5C4033] dark:text-[#C9C2B2]">{a.motif_summary}</p>
                        {a.preferred_date && (
                          <p className="text-[11px] text-[#78655A] tabular-nums">
                            Date souhaitée : {formatGabonDateTime(a.preferred_date)}
                          </p>
                        )}
                        {a.responsible_note && (
                          <p className="text-[11px] text-[#1B4332] dark:text-[#A68438]">
                            Note du responsable : {a.responsible_note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'documents' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3 text-xs">
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Mes documents &amp; comptes rendus autorisés
              </h2>
              {documents.length === 0 ? (
                <p className="text-[#5C4033] dark:text-[#C9C2B2]">
                  Aucun document confidentiel autorisé n’est encore disponible.
                </p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="py-3 border-b border-[#EFECE4] dark:border-[#253B2F] flex justify-between"
                  >
                    <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                      {doc.title} ({doc.document_type})
                    </span>
                    <span className="text-[#78655A] tabular-nums">
                      {formatGabonDateTime(doc.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'messages' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs">
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Messagerie privée avec le responsable spirituel
              </h2>
              <div className="space-y-2.5 max-h-80 overflow-y-auto p-3 bg-[#F8F6F0] dark:bg-[#111411] rounded-lg">
                {messages.length === 0 ? (
                  <p className="text-[#78655A]">Aucun échange privé pour le moment.</p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-lg border ${
                        m.sender_role === 'patient'
                          ? 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#DFDAD0] dark:border-[#2C3F33]'
                          : 'bg-[#1B4332]/10 border-[#1B4332]/30'
                      }`}
                    >
                      <p className="font-semibold text-[11px] text-[#A68438]">
                        {m.sender_role === 'patient' ? 'Vous' : 'Papa Eli (Responsable)'} ·{' '}
                        {formatGabonDateTime(m.created_at)}
                      </p>
                      <p className="mt-1 text-[#111411] dark:text-[#F8F6F0]">{m.body}</p>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendMessage} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder="Écrire un message confidentiel…"
                  className="flex-1 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                />
                <button
                  type="submit"
                  disabled={isTableUnavailable('private_messages')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  Envoyer
                </button>
              </form>
            </div>
          )}

          {tab === 'chat' && (
            <MessagingWorkspace
              heading="Messages"
              onUnreadCountChange={setUnreadChatCount}
            />
          )}

          {tab === 'video' && (
            <PatientOnlineConsultationsPanel
              key={selectedVideoAppointmentId ?? 'default'}
              userId={user.id}
              appointments={appointments}
              initialAppointmentId={selectedVideoAppointmentId}
              onRefreshParent={loadData}
            />
          )}
        </>
      )}
    </div>
  );
};
