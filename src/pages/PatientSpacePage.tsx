import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  Calendar,
  ClipboardList,
  FileText,
  HelpCircle,
  KeyRound,
  Lock,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
  Video,
} from 'lucide-react';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { OnlineUsersPanel } from '../components/presence/OnlineUsersPanel';
import { ConsultationInfoPanel } from '../components/patient/ConsultationInfoPanel';
import { PatientOnlineConsultationsPanel } from '../components/patient/PatientOnlineConsultationsPanel';
import { PatientRemindersPanel } from '../components/patient/PatientRemindersPanel';
import { PatientRequestsPanel } from '../components/patient/PatientRequestsPanel';
import { WorkspaceShell, type WorkspaceNavItem } from '../components/workspace/WorkspaceShell';
import {
  WorkspaceAlertBanner,
  WorkspaceEmptyState,
  WorkspaceHeroHeader,
  WorkspaceLoadingRows,
  WorkspaceSectionCard,
  WorkspaceStatRow,
  WorkspaceStatusText,
} from '../components/workspace/WorkspacePrimitives';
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
import { formatConsultationModeShort } from '../utils/consultationSchedule';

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
  const [preselectedCategoryId, setPreselectedCategoryId] = useState<string | null>(null);
  const [tab, setTab] = useState<
    | 'presentation'
    | 'demandes'
    | 'rappels'
    | 'dossier'
    | 'rdv'
    | 'documents'
    | 'messages'
    | 'chat'
    | 'video'
    | 'faq'
  >(() => {
    if (initialView === 'video' || requestedTab === 'consultations' || requestedTab === 'video') {
      return 'video';
    }
    if (requestedTab === 'presentation' || requestedTab === 'nima' || requestedTab === 'types') {
      return 'presentation';
    }
    if (requestedTab === 'faq') return 'faq';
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
  const [apptMode, setApptMode] = useState<ConsultationMode>('video');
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

  const TAB_TITLES: Record<typeof tab, { title: string; breadcrumb: string }> = {
    presentation: { title: 'Présentation du Nima & Types', breadcrumb: 'Consultations' },
    demandes: { title: 'Nouvelle demande & Mes consultations', breadcrumb: 'Accompagnement' },
    rappels: { title: 'Rappels & Notifications', breadcrumb: 'Accompagnement' },
    rdv: { title: 'Mes rendez-vous', breadcrumb: 'Accompagnement' },
    video: { title: 'Visioconférence & Appel audio', breadcrumb: 'Consultations' },
    chat: { title: 'Messagerie instantanée', breadcrumb: 'Consultations' },
    messages: { title: 'Échanges privés', breadcrumb: 'Consultations' },
    faq: { title: 'Questions fréquentes', breadcrumb: 'Accompagnement' },
    dossier: { title: 'Dossier personnel & consignes', breadcrumb: 'Confidentialité' },
    documents: { title: 'Documents personnels', breadcrumb: 'Confidentialité' },
  };

  const navItems: WorkspaceNavItem[] = [
    { id: 'presentation', label: 'Le Nima & Types', icon: <Sparkles className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'demandes', label: 'Mes consultations', icon: <ClipboardList className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'rdv', label: 'Mes rendez-vous', icon: <Calendar className="w-[18px] h-[18px]" />, group: 'Accompagnement', badge: appointments.length || undefined, badgeTone: 'neutral' },
    { id: 'rappels', label: 'Notifications & Rappels', icon: <BellRing className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'faq', label: 'Questions fréquentes', icon: <HelpCircle className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'video', label: 'Visioconférence', icon: <Video className="w-[18px] h-[18px]" />, group: 'Consultations' },
    { id: 'chat', label: 'Messages directs', icon: <MessageCircle className="w-[18px] h-[18px]" />, group: 'Consultations', badge: unreadChatCount },
    { id: 'messages', label: 'Messagerie privée', icon: <MessageSquare className="w-[18px] h-[18px]" />, group: 'Consultations', badge: messages.length || undefined, badgeTone: 'neutral' },
    { id: 'dossier', label: 'Mon dossier & consignes', icon: <ShieldCheck className="w-[18px] h-[18px]" />, group: 'Confidentialité' },
    { id: 'documents', label: 'Documents personnels', icon: <FileText className="w-[18px] h-[18px]" />, group: 'Confidentialité', badge: documents.length || undefined, badgeTone: 'neutral' },
  ];

  const confirmedAppointmentsCount = appointments.filter((a) => a.status === 'confirmed').length;

  return (
    <WorkspaceShell
      spaceId="patient"
      spaceLabel="Espace Patient"
      spaceSubtitle="Confidentiel & apaisant"
      pageTitle={TAB_TITLES[tab].title}
      pageBreadcrumb={TAB_TITLES[tab].breadcrumb}
      navItems={navItems}
      navGroups={[
        { id: 'Accompagnement', label: 'Accompagnement' },
        { id: 'Consultations', label: 'Consultations' },
        { id: 'Confidentialité', label: 'Confidentialité' },
      ]}
      activeId={tab}
      onSelect={(id) => setTab(id as typeof tab)}
      headerActions={
        <button
          type="button"
          onClick={() => void loadData()}
          title="Actualiser mes données confidentielles"
          className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[var(--ws-border)] text-[var(--ws-text-muted)] hover:text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      }
      footerLinks={
        <>
          <Link
            to="/espace-membre"
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors"
          >
            <User className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Espace Membre</span>
          </Link>
          <Link
            to="/espace-membre?tab=securite"
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Sécurité du compte</span>
          </Link>
        </>
      }
    >
      <WorkspaceHeroHeader
        kicker="MUNE NDAHU MAHANG · Espace protégé RLS"
        title={`Accompagnement privé de ${profile?.full_name || user.email}`}
        subtitle="Vos échanges, demandes et documents restent strictement confidentiels. Seuls vous et les accompagnants expressément autorisés y ont accès."
        actions={
          <button
            type="button"
            onClick={() => setTab('video')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Video className="w-4 h-4" />
            Visioconférence / Audio
          </button>
        }
      />

      <WorkspaceStatRow
        items={[
          {
            label: 'Rendez-vous',
            value: appointments.length,
            detail: `${confirmedAppointmentsCount} confirmé(s)`,
            icon: <Calendar className="w-4 h-4" />,
            onClick: () => setTab('rdv'),
          },
          {
            label: 'Documents autorisés',
            value: documents.length,
            detail: 'Comptes rendus & notes',
            icon: <FileText className="w-4 h-4" />,
            onClick: () => setTab('documents'),
          },
          {
            label: 'Échanges privés',
            value: messages.length,
            detail: 'Fil confidentiel dédié',
            icon: <MessageSquare className="w-4 h-4" />,
            onClick: () => setTab('messages'),
          },
          {
            label: 'Messages directs',
            value: unreadChatCount,
            detail: 'Non lu(s)',
            icon: <MessageCircle className="w-4 h-4" />,
            onClick: () => setTab('chat'),
          },
        ]}
      />

      <OnlineUsersPanel
        showDirectory={false}
        title="Confidentialité de ma présence"
      />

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
        <WorkspaceAlertBanner
          tone={feedback.type === 'error' ? 'error' : 'success'}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {loading ? (
        <WorkspaceSectionCard title="Chargement sécurisé de votre espace">
          <WorkspaceLoadingRows rows={4} />
        </WorkspaceSectionCard>
      ) : (
        <>
          {tab === 'presentation' && (
            <ConsultationInfoPanel
              section="presentation"
              onStartRequest={(categoryId) => {
                setPreselectedCategoryId(categoryId ?? null);
                setTab('demandes');
              }}
            />
          )}

          {tab === 'faq' && (
            <ConsultationInfoPanel
              section="faq"
              onStartRequest={(categoryId) => {
                setPreselectedCategoryId(categoryId ?? null);
                setTab('demandes');
              }}
            />
          )}

          {tab === 'demandes' && (
            <PatientRequestsPanel
              profile={profile}
              appointments={appointments}
              preselectedCategoryId={preselectedCategoryId}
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
              <WorkspaceSectionCard
                title="Mon dossier personnel (18+)"
                subtitle="Informations confidentielles transmises à votre accompagnant"
                className="lg:col-span-7"
              >
                <form onSubmit={handleSaveDossier} className="space-y-4 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer text-[var(--ws-text-muted)]">
                    <input
                      type="checkbox"
                      checked={isAdult}
                      onChange={(e) => setIsAdult(e.target.checked)}
                      className="mt-0.5 accent-[#1D3557]"
                    />
                    <span>J’atteste être majeur(e) (18 ans ou plus).</span>
                  </label>
                  <div>
                    <label className="block font-medium text-[var(--ws-text)] mb-1.5">
                      Éléments préalables personnels (confidentiels)
                    </label>
                    <textarea
                      rows={5}
                      value={intakeNotes}
                      onChange={(e) => setIntakeNotes(e.target.value)}
                      placeholder="Précisez votre démarche ou vos questions pour Papa Eli…"
                      className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#457B9D]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isTableUnavailable('patient_records')}
                    className="px-5 py-2.5 bg-[#1D3557] text-[#F8F9FA] rounded-lg font-medium hover:bg-[#152842] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Enregistrer mon dossier
                  </button>
                </form>
              </WorkspaceSectionCard>

              <WorkspaceSectionCard
                title="Consignes validées par Papa Eli"
                className="lg:col-span-5"
              >
                <div className="space-y-3 text-xs">
                  <p className="text-[var(--ws-text-muted)] whitespace-pre-line leading-relaxed">
                    {record?.follow_up_instructions ||
                      'Aucune consigne spécifique enregistrée pour le moment.'}
                  </p>
                  {record?.spiritual_guidance && (
                    <div className="p-3.5 bg-[var(--ws-surface-muted)] border border-[var(--ws-border)] rounded-lg">
                      <p className="font-semibold text-[var(--ws-text)]">Orientation autorisée</p>
                      <p className="mt-1 text-[var(--ws-text-muted)] leading-relaxed">
                        {record.spiritual_guidance}
                      </p>
                    </div>
                  )}
                </div>
              </WorkspaceSectionCard>
            </div>
          )}

          {tab === 'rdv' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
              <WorkspaceSectionCard title="Demander un rendez-vous" className="lg:col-span-5">
                <form onSubmit={handleRequestAppointment} className="space-y-4">
                  <div>
                    <label className="block font-medium text-[var(--ws-text)] mb-1.5">
                      Mode de consultation
                    </label>
                    <select
                      value={apptMode}
                      onChange={(e) => setApptMode(e.target.value as ConsultationMode)}
                      className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#457B9D]"
                    >
                      <option value="video">Visioconférence (privée intégrée)</option>
                      <option value="audio">Appel audio (privé intégré)</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="in_person">En présentiel à Ntoum</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ws-text)] mb-1.5">
                      Date souhaitée (optionnel)
                    </label>
                    <input
                      type="datetime-local"
                      value={apptDate}
                      onChange={(e) => setApptDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#457B9D]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ws-text)] mb-1.5">
                      Objet de la demande
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={motif}
                      onChange={(e) => setMotif(e.target.value)}
                      className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#457B9D]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isTableUnavailable('appointments')}
                    className="w-full py-2.5 bg-[#1D3557] text-[#F8F9FA] rounded-lg font-medium hover:bg-[#152842] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Envoyer la demande
                  </button>
                </form>
              </WorkspaceSectionCard>

              <WorkspaceSectionCard
                title="Mes demandes et rendez-vous"
                subtitle={
                  availability.length > 0
                    ? `${availability.length} créneau(x) ouvert(s) par la direction spirituelle`
                    : undefined
                }
                className="lg:col-span-7"
              >
                {appointments.length === 0 ? (
                  <WorkspaceEmptyState
                    icon={<Calendar className="w-5 h-5" />}
                    title="Aucun rendez-vous"
                    description="Vos demandes de rencontre en présentiel ou par visioconférence apparaîtront ici."
                  />
                ) : (
                  <div className="divide-y divide-[var(--ws-border)]">
                    {appointments.map((a) => (
                      <div key={a.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-[var(--ws-text)]">
                            {formatConsultationModeShort(a.consultation_mode)}
                          </p>
                          <WorkspaceStatusText
                            tone={
                              a.status === 'confirmed'
                                ? 'success'
                                : a.status === 'cancelled'
                                ? 'danger'
                                : 'warning'
                            }
                            label={
                              a.status === 'confirmed'
                                ? 'Confirmé'
                                : a.status === 'postponed'
                                  ? 'Reporté'
                                  : a.status === 'completed'
                                    ? 'Terminé'
                                    : a.status === 'cancelled'
                                      ? 'Annulé'
                                      : a.status === 'refused'
                                        ? 'Refusé'
                                        : a.status === 'in_progress'
                                          ? 'En cours'
                                          : a.status === 'accepted'
                                            ? 'Accepté'
                                            : a.status === 'no_show'
                                              ? 'Absent'
                                              : 'En attente de confirmation'
                            }
                          />
                        </div>
                        <p className="text-[var(--ws-text-muted)]">{a.motif_summary}</p>
                        {a.preferred_date && (
                          <p className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                            Date souhaitée : {formatGabonDateTime(a.preferred_date)}
                          </p>
                        )}
                        {a.responsible_note && (
                          <p className="text-[11px] text-[#457B9D]">
                            Note du responsable : {a.responsible_note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </WorkspaceSectionCard>
            </div>
          )}

          {tab === 'documents' && (
            <WorkspaceSectionCard
              title="Mes documents et comptes rendus autorisés"
              subtitle="Accès strictement réservé à votre compte patient"
            >
              {documents.length === 0 ? (
                <WorkspaceEmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="Aucun document disponible"
                  description="Les comptes rendus partagés par votre accompagnant apparaîtront ici."
                />
              ) : (
                <div className="divide-y divide-[var(--ws-border)] text-xs">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-medium text-[var(--ws-text)]">{doc.title}</p>
                        <p className="text-[11px] text-[var(--ws-text-subtle)]">{doc.document_type}</p>
                      </div>
                      <span className="text-[var(--ws-text-subtle)] tabular-nums">
                        {formatGabonDateTime(doc.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </WorkspaceSectionCard>
          )}

          {tab === 'messages' && (
            <WorkspaceSectionCard
              title="Messagerie privée avec le responsable spirituel"
              subtitle="Fil d’échange confidentiel dédié à votre suivi"
            >
              <div className="space-y-4 text-xs">
                <div className="space-y-2.5 max-h-80 overflow-y-auto p-3.5 bg-[var(--ws-bg)] border border-[var(--ws-border)] rounded-xl">
                  {messages.length === 0 ? (
                    <p className="text-[var(--ws-text-subtle)]">Aucun échange privé pour le moment.</p>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`p-3 rounded-lg border ${
                          m.sender_role === 'patient'
                            ? 'bg-[var(--ws-surface)] border-[var(--ws-border)]'
                            : 'bg-[#457B9D]/10 border-[#457B9D]/30'
                        }`}
                      >
                        <p className="font-semibold text-[11px] text-[#457B9D] tabular-nums">
                          {m.sender_role === 'patient' ? 'Vous' : 'Papa Eli (Responsable)'} ·{' '}
                          {formatGabonDateTime(m.created_at)}
                        </p>
                        <p className="mt-1 text-[var(--ws-text)] leading-relaxed">{m.body}</p>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handleSendMessage} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Écrire un message confidentiel…"
                    className="flex-1 px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#457B9D]"
                  />
                  <button
                    type="submit"
                    disabled={isTableUnavailable('private_messages')}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#1D3557] text-[#F8F9FA] rounded-lg font-medium hover:bg-[#152842] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Envoyer
                  </button>
                </form>
              </div>
            </WorkspaceSectionCard>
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
    </WorkspaceShell>
  );
};
