import { MotionConfig } from 'framer-motion';
import { BrowserRouter } from 'react-router-dom';
import { SeoHead } from './components/SeoHead';
import { AuthProvider } from './contexts/AuthContext';
import { SiteConfigProvider } from './contexts/SiteConfigContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AppRoutes } from './routes/AppRoutes';

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <SiteConfigProvider>
              <SeoHead />
              <AppRoutes />
            </SiteConfigProvider>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </MotionConfig>
  );
}

export default App;
