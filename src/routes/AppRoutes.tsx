import React, { Suspense, lazy } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { PublicLayout } from '../layouts/PublicLayout';
import { AuthPage } from '../pages/AuthPage';
import { LegalPage } from '../pages/LegalPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PublicPageShell } from '../pages/PublicPageShell';
import { SpaceSelectorPage } from '../pages/SpaceSelectorPage';
import { useAuth } from '../contexts/AuthContext';
import { ProtectedRoute } from './ProtectedRoute';

const MemberSpacePage = lazy(() =>
  import('../pages/MemberSpacePage').then((m) => ({ default: m.MemberSpacePage }))
);
const PatientSpacePage = lazy(() =>
  import('../pages/PatientSpacePage').then((m) => ({ default: m.PatientSpacePage }))
);
const ResponsibleSpacePage = lazy(() =>
  import('../pages/ResponsibleSpacePage').then((m) => ({ default: m.ResponsibleSpacePage }))
);
const EditorSpacePage = lazy(() =>
  import('../pages/EditorSpacePage').then((m) => ({ default: m.EditorSpacePage }))
);
const AdminDashboardPage = lazy(() =>
  import('../pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);

const LazyFallback: React.FC = () => (
  <div className="min-h-[50vh] flex items-center justify-center text-xs text-[#5C4033] dark:text-[#C9C2B2]">
    MUNE NDAHU MAHANG · Chargement de l’espace…
  </div>
);

const VideoConsultationRoute: React.FC = () => {
  const { roles } = useAuth();
  if (roles.includes('spiritual_responsible') || roles.includes('administrator')) {
    return <ResponsibleSpacePage initialTab="consultations" />;
  }
  return <PatientSpacePage initialView="video" />;
};

export const AppRoutes: React.FC = () => {
  const location = useLocation();

  return (
    <PublicLayout>
      <AnimatePresence mode="wait">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: TEMPLE_EASE }}
        >
          <Suspense fallback={<LazyFallback />}>
            <Routes location={location}>
              {/* Accueil */}
              <Route path="/" element={<PublicPageShell page="accueil" />} />

              {/* Le Temple */}
              <Route path="/temple" element={<PublicPageShell page="temple" />} />
              <Route path="/tradition" element={<PublicPageShell page="tradition" />} />
              <Route path="/lignee" element={<PublicPageShell page="tradition" />} />
              <Route path="/papa-eli" element={<PublicPageShell page="papa-eli" />} />
              <Route path="/mission" element={<PublicPageShell page="mission" />} />

              {/* Nos Activités */}
              <Route path="/activites" element={<PublicPageShell page="activites" />} />
              <Route path="/comment-consulter" element={<PublicPageShell page="comment-consulter" />} />
              <Route path="/visiteurs-etranger" element={<PublicPageShell page="visiteurs-etranger" />} />
              <Route path="/services" element={<PublicPageShell page="services" />} />

              {/* Médiathèque */}
              <Route path="/galerie" element={<PublicPageShell page="galerie" />} />
              <Route path="/videos" element={<PublicPageShell page="videos" />} />
              <Route path="/publications" element={<PublicPageShell page="publications" />} />
              <Route path="/actualites" element={<PublicPageShell page="actualites" />} />

              {/* Événements */}
              <Route path="/calendrier" element={<PublicPageShell page="calendrier" />} />
              <Route path="/evenements" element={<PublicPageShell page="evenements" />} />
              <Route path="/annonces" element={<PublicPageShell page="annonces" />} />

              {/* Contact, FAQ & Pages légales */}
              <Route path="/contact" element={<PublicPageShell page="contact" />} />
              <Route path="/faq" element={<PublicPageShell page="faq" />} />
              <Route path="/politique-confidentialite" element={<LegalPage page="privacy" />} />
              <Route path="/conditions-utilisation" element={<LegalPage page="terms" />} />
              <Route path="/mentions-legales" element={<LegalPage page="legal" />} />

              {/* Authentification (Mon Espace) */}
              <Route path="/connexion" element={<AuthPage mode="login" />} />
              <Route path="/inscription" element={<AuthPage mode="register" />} />
              <Route
                path="/reinitialiser-mot-de-passe"
                element={<AuthPage mode="login" initialRecovery />}
              />

              {/* Sélecteur d'espace multi-rôles */}
              <Route
                path="/choisir-espace"
                element={
                  <ProtectedRoute>
                    <SpaceSelectorPage />
                  </ProtectedRoute>
                }
              />

              {/* Les 5 espaces officiels distincts et protégés */}
              <Route
                path="/espace-membre"
                element={
                  <ProtectedRoute
                    requiredRoles={[
                      'member',
                      'patient',
                      'editor',
                      'spiritual_responsible',
                      'administrator',
                    ]}
                  >
                    <MemberSpacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/espace-patient"
                element={
                  <ProtectedRoute requiredRoles={['patient']}>
                    <PatientSpacePage initialView="dashboard" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/visioconference"
                element={
                  <ProtectedRoute requiredRoles={['patient', 'spiritual_responsible']}>
                    <VideoConsultationRoute />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/espace-editeur"
                element={
                  <ProtectedRoute requiredRoles={['editor']}>
                    <EditorSpacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/espace-direction-spirituelle"
                element={
                  <ProtectedRoute requiredRoles={['spiritual_responsible', 'administrator']}>
                    <ResponsibleSpacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/administration"
                element={
                  <ProtectedRoute requiredRoles={['spiritual_responsible', 'administrator']}>
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />

              {/* Redirections rétrocompatibles (anciennes URL préservées) */}
              <Route path="/espace-client" element={<Navigate to="/espace-membre" replace />} />
              <Route
                path="/espace-responsable"
                element={<Navigate to="/espace-direction-spirituelle" replace />}
              />

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </motion.div>
      </AnimatePresence>
    </PublicLayout>
  );
};
