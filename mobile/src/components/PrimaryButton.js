import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { palette } from '../lib/theme';

export default function PrimaryButton({ label, onPress, disabled = false }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    backgroundColor: palette.navy,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  disabled: {
    opacity: 0.6
  },
  label: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800'
  }
});
