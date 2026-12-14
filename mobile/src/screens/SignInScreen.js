import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput } from 'react-native';
import ScreenShell from '../components/ScreenShell';
import SectionCard from '../components/SectionCard';
import PrimaryButton from '../components/PrimaryButton';
import { useAuth } from '../context/AuthContext';
import { palette } from '../lib/theme';

export default function SignInScreen({ navigation }) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const onSubmit = async () => {
    if (!email || !password) {
      Alert.alert('Missing info', 'Enter email and password.');
      return;
    }

    await signIn({ email, firstName: 'River City', lastName: 'Customer' });
    navigation.goBack();
  };

  return (
    <ScreenShell>
      <Text style={styles.title}>Sign In</Text>
      <SectionCard>
        <TextInput style={styles.input} placeholder="Email" autoCapitalize="none" value={email} onChangeText={setEmail} />
        <TextInput style={styles.input} placeholder="Password" secureTextEntry value={password} onChangeText={setPassword} />
        <PrimaryButton label="Sign In" onPress={onSubmit} />
      </SectionCard>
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
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: palette.text
  }
});
