import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { colors, fonts } from '../lib/theme';
import { Button, Choice, Field, Message } from './ui';

// Sign in without a password: we email or text a 6-digit code. A new email or
// phone gets an account, so everyone who has ordered can get in. Anyone who set
// a password on the website can use that instead.
export default function SignInPanel({ onSignedIn }) {
  const auth = useAuth();
  const [mode, setMode] = useState('email');
  const [contact, setContact] = useState('');
  const [step, setStep] = useState('ask');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const byText = mode === 'phone';
  const who = byText ? { phone: contact.trim() } : { email: contact.trim() };

  const check = () => {
    if (byText ? contact.replace(/\D/g, '').length < 10 : !/^\S+@\S+\.\S+$/.test(contact.trim())) {
      setError(byText ? 'Enter a 10-digit phone number.' : 'Enter a valid email.');
      return false;
    }
    return true;
  };

  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    check() &&
    run(async () => {
      await api.sendSignInCode(who);
      setCode('');
      setStep('code');
      setNote(`If ${byText ? 'that number' : 'that email'} can get messages from us, a code is on its way. It works for 15 minutes.`);
    });

  const finish = async (session) => {
    await auth.signIn(session);
    if (onSignedIn) onSignedIn();
  };

  const verify = () => {
    if (code.replace(/\D/g, '').length !== 6) {
      setError('Enter the 6-digit code.');
      return;
    }
    run(async () => finish(await api.verifySignInCode({ ...who, code: code.replace(/\D/g, '') })));
  };

  const withPassword = () =>
    check() &&
    run(async () => {
      if (!password) throw new Error('Enter your password.');
      await finish(await api.passwordSignIn(contact.trim(), password));
    });

  const switchMode = (next) => {
    setMode(next);
    setContact('');
    setStep('ask');
    setError('');
    setNote('');
  };

  return (
    <View>
      <Text style={styles.title}>Ordered with us before?</Text>
      <Text style={styles.lede}>Sign in to see your orders, store credit and codes. We'll send you a code, no password needed.</Text>

      {step !== 'code' ? (
        <View style={styles.toggle}>
          <Choice label="Email" selected={!byText} onPress={() => switchMode('email')} style={styles.toggleChoice} />
          <Choice label="Text" selected={byText} onPress={() => switchMode('phone')} style={styles.toggleChoice} />
        </View>
      ) : null}

      {step === 'ask' ? (
        <>
          <Field
            key={mode}
            label={byText ? 'Phone' : 'Email'}
            value={contact}
            onChangeText={setContact}
            keyboardType={byText ? 'phone-pad' : 'email-address'}
            autoCapitalize="none"
            autoComplete={byText ? 'tel' : 'email'}
            textContentType={byText ? 'telephoneNumber' : 'emailAddress'}
          />
          <Button title={byText ? 'Text me a code' : 'Email me a code'} onPress={send} loading={busy} />
          {!byText ? <Button variant="link" title="Use a password instead" onPress={() => { setStep('password'); setError(''); }} /> : null}
        </>
      ) : null}

      {step === 'code' ? (
        <>
          <Message>{note}</Message>
          <Field
            label="6-digit code"
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
            onSubmitEditing={verify}
            style={{ marginTop: 10 }}
          />
          <Button title="Sign in" onPress={verify} loading={busy} />
          <Button variant="link" title="Send a new code" onPress={send} />
          <Button variant="link" title={byText ? 'Change number' : 'Change email'} onPress={() => { setStep('ask'); setError(''); }} />
        </>
      ) : null}

      {step === 'password' ? (
        <>
          <Field label="Password" value={password} onChangeText={setPassword} onSubmitEditing={withPassword} secureTextEntry autoComplete="current-password" textContentType="password" />
          <Button title="Sign in" onPress={withPassword} loading={busy} />
          <Button variant="link" title="Email me a code instead" onPress={() => { setStep('ask'); setError(''); }} />
        </>
      ) : null}

      {error ? <Message type="error">{error}</Message> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fonts.serifSemi, fontSize: 22, color: colors.navy },
  lede: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted, marginTop: 4, marginBottom: 12, lineHeight: 20 },
  toggle: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  toggleChoice: { flex: 1, alignItems: 'center' }
});
