import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import ScreenShell from '../components/ScreenShell';
import SectionCard from '../components/SectionCard';
import PrimaryButton from '../components/PrimaryButton';
import { lookupOrder } from '../lib/api';
import { palette } from '../lib/theme';

export default function OrderLookupScreen() {
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  const onLookup = async () => {
    setLoading(true);
    try {
      const payload = await lookupOrder({
        reference,
        email,
        phone
      });
      setResult(payload.order);
    } catch (error) {
      Alert.alert('Lookup failed', error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenShell>
      <Text style={styles.title}>Find an Order</Text>
      <SectionCard>
        <Text style={styles.copy}>Use a 6-character reference, or the checkout email and phone.</Text>
        <TextInput style={styles.input} placeholder="Order reference" value={reference} onChangeText={setReference} />
        <TextInput style={styles.input} placeholder="Email" value={email} onChangeText={setEmail} />
        <TextInput style={styles.input} placeholder="Phone" value={phone} onChangeText={setPhone} />
        <PrimaryButton label={loading ? 'Searching...' : 'Find Order'} onPress={onLookup} disabled={loading} />
      </SectionCard>

      {result ? (
        <SectionCard>
          <Text style={styles.resultTitle}>Order {result.reference}</Text>
          <Text style={styles.copy}>Status: {result.status}</Text>
          <Text style={styles.copy}>Total: ${Number(result.total || 0).toFixed(2)}</Text>
          <Text style={styles.copy}>
            {result.items.map((item) => `${item.quantity} x ${item.name}`).join(', ')}
          </Text>
        </SectionCard>
      ) : null}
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
  copy: {
    color: palette.muted,
    lineHeight: 22
  },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: palette.text
  },
  resultTitle: {
    color: palette.navy,
    fontSize: 20,
    fontWeight: '800'
  }
});
