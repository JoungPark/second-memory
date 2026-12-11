import { LoginButton as SharedLoginButton } from '@second-memory/ui';
import { Pressable, StyleSheet, Text } from 'react-native';

export function LoginButton() {
  return (
    <SharedLoginButton>
      {({ loading, signInWithGoogle }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: loading }}
          disabled={loading}
          onPress={() => void signInWithGoogle()}
          style={({ pressed }) => [styles.button, pressed && styles.pressed, loading && styles.disabled]}
        >
          <Text style={[styles.label, loading && styles.disabledLabel]}>
            {loading ? 'Loading…' : 'Sign in with Google'}
          </Text>
          <Text style={[styles.label, loading && styles.disabledLabel]} aria-hidden>
            →
          </Text>
        </Pressable>
      )}
    </SharedLoginButton>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    borderRadius: 9,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#2b4b3a',
  },
  pressed: {
    backgroundColor: '#203a2c',
  },
  label: {
    flexShrink: 1,
    color: '#fffdf7',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  disabled: {
    backgroundColor: '#e4ece0',
  },
  disabledLabel: {
    color: '#505d50',
  },
});
