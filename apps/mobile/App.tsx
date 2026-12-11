import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppContent } from '@/components/AppContent';
import { MobileAuthProvider } from '@/components/MobileAuthProvider';

export default function App() {
  return (
    <MobileAuthProvider>
      <SafeAreaProvider>
        <AppContent />
      </SafeAreaProvider>
    </MobileAuthProvider>
  );
}
