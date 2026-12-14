import React from 'react';
import { Text, StyleSheet } from 'react-native';
import ScreenShell from '../components/ScreenShell';
import SectionCard from '../components/SectionCard';
import PrimaryButton from '../components/PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { palette } from '../lib/theme';

export default function AccountScreen({ navigation }) {
  const { user, signOut } = useAuth();

  return (
    <ScreenShell>
      <Text style={styles.title}>Account</Text>
      {user ? (
        <SectionCard>
          <Text style={styles.cardTitle}>
            {user.firstName} {user.lastName}
          </Text>
          <Text style={styles.copy}>{user.email}</Text>
          <PrimaryButton label="Sign Out" onPress={signOut} />
          <PrimaryButton label="Find an Order" onPress={() => navigation.navigate('OrderLookup')} />
        </SectionCard>
      ) : (
        <SectionCard>
          <Text style={styles.cardTitle}>Customer access</Text>
          <Text style={styles.copy}>Sign in to view saved profile details and order history.</Text>
          <PrimaryButton label="Sign In" onPress={() => navigation.navigate('SignIn')} />
          <PrimaryButton label="Find an Order" onPress={() => navigation.navigate('OrderLookup')} />
        </SectionCard>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  title: {
    paddingTop: 22,
    color: palette.navy,
    fontSize: 30,
    fontWeight: '800'
  },
  cardTitle: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '800'
  },
  copy: {
    color: palette.muted,
    lineHeight: 22
  }
});
