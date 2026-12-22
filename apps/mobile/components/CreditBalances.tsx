import { formatCreditReset, useCredits } from '@second-memory/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export function CreditBalances() {
  const { balance, failed, refresh } = useCredits();

  return (
    <View style={styles.container}>
      {balance ? (
        <>
          <View style={styles.line} accessibilityLiveRegion="polite">
            <Text style={styles.text}>Note credits {balance.noteRemaining}</Text>
            <Text style={styles.text}>Ask credits {balance.askRemaining}</Text>
            <Text style={styles.text}>Resets {formatCreditReset(balance.resetsAt)}</Text>
          </View>
          {balance.askRemaining === 1 ? <Text style={styles.text}>Saving a summary also uses 1 Ask credit</Text> : null}
        </>
      ) : !failed ? (
        <Text style={styles.text}>Loading credits…</Text>
      ) : null}
      {failed ? (
        <View style={styles.line}>
          <Text accessibilityLiveRegion="polite" style={styles.text}>
            {balance ? 'Could not refresh credits.' : 'Credits unavailable.'}
          </Text>
          <Pressable accessibilityRole="button" onPress={refresh} hitSlop={8}>
            <Text style={[styles.text, styles.retry]}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 4 },
  line: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 },
  text: { color: '#52525b', fontSize: 13 },
  retry: { fontWeight: '600', textDecorationLine: 'underline' },
});
