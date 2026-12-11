import { signInCopy } from '@second-memory/ui';
import { StatusBar } from 'expo-status-bar';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LoginButton } from '@/components/LoginButton';

const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });

export function SignInScreen() {
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <View style={styles.brand}>
            <View style={styles.book} aria-hidden>
              <View style={[styles.bookPage, styles.bookPageLeft]} />
              <View style={[styles.bookPage, styles.bookPageRight]} />
            </View>
            <Text style={styles.brandName}>{signInCopy.productName}</Text>
          </View>

          <View style={styles.intro}>
            <Text accessibilityRole="header" style={styles.headline}>
              {signInCopy.headline}
              {'\n'}
              <Text style={styles.emphasis}>{signInCopy.headlineEmphasis}</Text>
            </Text>
            <Text style={styles.description}>{signInCopy.description}</Text>
          </View>

          <View style={styles.examples}>
            <View style={[styles.example, styles.note]}>
              <Text style={styles.label}>{signInCopy.note.label}</Text>
              <Text style={styles.quote}>{signInCopy.note.text}</Text>
            </View>
            <Text style={styles.connector} aria-hidden>
              ↓
            </Text>
            <View style={[styles.example, styles.question]}>
              <Text style={styles.label}>{signInCopy.question.label}</Text>
              <Text style={styles.quote}>{signInCopy.question.text}</Text>
            </View>
          </View>

          <LoginButton />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f7f2e8',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  content: {
    width: '100%',
    maxWidth: 420,
    gap: 16,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  book: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: 10,
    borderColor: '#d8dfd1',
    backgroundColor: '#e4ece0',
  },
  bookPage: {
    width: 7,
    height: 10,
    borderWidth: 1,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    borderColor: '#2b4b3a',
  },
  bookPageLeft: {
    transform: [{ skewY: '8deg' }],
  },
  bookPageRight: {
    transform: [{ skewY: '-8deg' }],
  },
  brandName: {
    flexShrink: 1,
    color: '#2b4b3a',
    fontSize: 15,
    fontWeight: '600',
  },
  intro: {
    gap: 10,
  },
  headline: {
    color: '#232b23',
    fontFamily: serif,
    fontSize: 38,
    letterSpacing: -1.8,
  },
  emphasis: {
    color: '#2b4b3a',
    fontStyle: 'italic',
  },
  description: {
    color: '#505d50',
    fontSize: 15,
    lineHeight: 24,
  },
  examples: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#d8dfd1',
    borderRadius: 22,
    backgroundColor: '#eef0e4',
  },
  example: {
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#d8dfd1',
    borderRadius: 12,
    boxShadow: '0 5px 12px #293d2921',
  },
  note: {
    marginEnd: 14,
    backgroundColor: '#fffdf7',
  },
  question: {
    marginStart: 14,
    backgroundColor: '#e4ece0',
  },
  label: {
    color: '#2b4b3a',
    fontSize: 13,
    fontWeight: '600',
  },
  quote: {
    color: '#232b23',
    fontFamily: serif,
    fontSize: 18,
  },
  connector: {
    color: '#2b4b3a',
    textAlign: 'center',
    paddingVertical: 4,
  },
});
