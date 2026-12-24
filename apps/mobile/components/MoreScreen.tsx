import type { User } from 'firebase/auth';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

type MoreScreenProps = {
  user: User;
  onBack: () => void;
  onOpenIntegrations: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
};

type MenuItemProps = {
  label: string;
  onPress: () => void;
  tone?: 'default' | 'danger';
};

function MenuItem({ label, onPress, tone = 'default' }: MenuItemProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
      accessibilityRole="button"
      onPress={onPress}
    >
      <Text style={[styles.menuItemText, tone === 'danger' && styles.menuItemDanger]}>{label}</Text>
    </Pressable>
  );
}

export function MoreScreen({ user, onBack, onOpenIntegrations, onOpenSettings, onSignOut }: MoreScreenProps) {
  const displayName = user.displayName ?? user.email ?? 'User';

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable style={styles.backButton} accessibilityRole="button" onPress={onBack}>
          <Text style={styles.backButtonText}>← Back</Text>
        </Pressable>
        <Text style={styles.title}>More</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={styles.account}>
          <Text style={styles.accountName}>{displayName}</Text>
          {user.email ? <Text style={styles.accountEmail}>{user.email}</Text> : null}
        </View>

        <View style={styles.menu}>
          <MenuItem label="Integrations" onPress={onOpenIntegrations} />
          <View style={styles.divider} />
          <MenuItem label="Settings" onPress={onOpenSettings} />
          <View style={styles.divider} />
          <MenuItem label="Sign out" tone="danger" onPress={onSignOut} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 16,
    minHeight: 0,
  },
  header: {
    gap: 8,
  },
  backButton: {
    alignSelf: 'flex-start',
  },
  backButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3f3f46',
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: '#18181b',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 20,
    paddingBottom: 16,
  },
  account: {
    gap: 2,
  },
  accountName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#18181b',
  },
  accountEmail: {
    fontSize: 13,
    color: '#71717a',
  },
  menu: {
    borderWidth: 1,
    borderColor: '#e4e4e7',
    borderRadius: 8,
    backgroundColor: '#fafafa',
    overflow: 'hidden',
  },
  menuItem: {
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  menuItemPressed: {
    backgroundColor: '#f4f4f5',
  },
  menuItemText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#18181b',
  },
  menuItemDanger: {
    color: '#b91c1c',
  },
  divider: {
    height: 1,
    backgroundColor: '#e4e4e7',
  },
});
