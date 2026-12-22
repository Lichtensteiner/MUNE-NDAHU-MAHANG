import { MotionConfig } from 'framer-motion';
import { BrowserRouter } from 'react-router-dom';
import { SeoHead } from './components/SeoHead';
import { DirectCallOverlay } from './components/messaging/DirectCallOverlay';
import { AuthProvider } from './contexts/AuthContext';
import { DirectCallProvider } from './contexts/DirectCallContext';
import { SiteConfigProvider } from './contexts/SiteConfigContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AppRoutes } from './routes/AppRoutes';

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <DirectCallProvider>
              <SiteConfigProvider>
                <SeoHead />
                <AppRoutes />
                <DirectCallOverlay />
              </SiteConfigProvider>
            </DirectCallProvider>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </MotionConfig>
  );
}

export default App;
