import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts, radius, shadow } from '../lib/theme';

// Navy pill button (primary), outlined (secondary) or text-only (link).
export function Button({ title, onPress, variant = 'primary', disabled, loading, style, small }) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || loading) }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        primary ? styles.buttonPrimary : variant === 'link' ? styles.buttonLink : styles.buttonSecondary,
        (disabled || loading) && styles.buttonDisabled,
        pressed && !disabled && styles.pressed,
        style
      ]}
    >
      {loading ? (
        <ActivityIndicator color={primary ? colors.cream : colors.navy} />
      ) : (
        <Text style={[styles.buttonText, small && styles.buttonTextSmall, primary ? styles.buttonTextPrimary : styles.buttonTextSecondary]}>{title}</Text>
      )}
    </Pressable>
  );
}

// A round filter pill: filled when chosen.
export function Pill({ label, active, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(active) }}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, active && styles.pillActive, pressed && styles.pressed]}
    >
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </Pressable>
  );
}

// A choice in a builder (layer, sauce, size): outlined, navy when picked.
export function Choice({ label, detail, selected, onPress, disabled, style }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, disabled && styles.buttonDisabled, pressed && styles.pressed, style]}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text>
      {detail ? <Text style={[styles.choiceDetail, selected && styles.choiceTextSelected]}>{detail}</Text> : null}
    </Pressable>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, label }) {
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Fewer ${label || ''}`} onPress={() => onChange(Math.max(min, value - 1))} style={styles.stepperButton} hitSlop={6}>
        <Text style={styles.stepperSymbol}>−</Text>
      </Pressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`More ${label || ''}`}
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        style={[styles.stepperButton, value >= max && styles.buttonDisabled]}
        hitSlop={6}
      >
        <Text style={styles.stepperSymbol}>+</Text>
      </Pressable>
    </View>
  );
}

export function Field({ label, style, ...props }) {
  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TextInput placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel={label} aria-label={props.accessibilityLabel || label} {...props} />
    </View>
  );
}

export function Checkbox({ checked, onChange, title, detail }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(checked) }} onPress={() => onChange(!checked)} style={styles.checkRow}>
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>{checked ? <Text style={styles.checkMark}>✓</Text> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.checkTitle}>{title}</Text>
        {detail ? <Text style={styles.checkDetail}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, style }) {
  return <Text style={[styles.sectionTitle, style]}>{children}</Text>;
}

export function Eyebrow({ children, style }) {
  return <Text style={[styles.eyebrow, style]}>{children}</Text>;
}

export function Message({ type = 'info', children }) {
  if (!children) return null;
  return (
    <View style={[styles.message, type === 'error' ? styles.messageError : styles.messageInfo]}>
      <Text style={[styles.messageText, type === 'error' && { color: colors.errorText }]}>{children}</Text>
    </View>
  );
}

// The round × that closes a sheet or builder, as on the website.
export function CloseButton({ onPress, style }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.close, pressed && styles.pressed, style]}>
      <Text style={styles.closeText}>×</Text>
    </Pressable>
  );
}

export function Tag({ children }) {
  return (
    <View style={styles.tag}>
      <Text style={styles.tagText}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  button: { minHeight: 50, borderRadius: radius.pill, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  buttonSmall: { minHeight: 38, paddingHorizontal: 16 },
  buttonPrimary: { backgroundColor: colors.navy },
  buttonSecondary: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.navy },
  buttonLink: { backgroundColor: 'transparent', minHeight: 40 },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { fontFamily: fonts.mono, fontSize: 14, letterSpacing: 1.4, textTransform: 'uppercase' },
  buttonTextSmall: { fontSize: 12, letterSpacing: 1.1 },
  buttonTextPrimary: { color: colors.cream },
  buttonTextSecondary: { color: colors.navy },
  pill: { paddingVertical: 8, paddingHorizontal: 15, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, marginRight: 8 },
  pillActive: { backgroundColor: colors.steel, borderColor: colors.steel },
  pillText: { fontFamily: fonts.mono, fontSize: 13, color: colors.navy, letterSpacing: 0.6 },
  pillTextActive: { color: colors.white },
  choice: { borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.tile, paddingVertical: 11, paddingHorizontal: 14, backgroundColor: colors.white, marginBottom: 8 },
  choiceSelected: { borderColor: colors.navy, backgroundColor: colors.navy },
  choiceText: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  choiceDetail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 2 },
  choiceTextSelected: { color: colors.cream },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: radius.pill, backgroundColor: colors.white },
  stepperButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  stepperSymbol: { fontFamily: fonts.sansBold, fontSize: 20, color: colors.navy, lineHeight: 22 },
  stepperValue: { minWidth: 24, textAlign: 'center', fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  field: { marginBottom: 12 },
  fieldLabel: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.navy, marginBottom: 6 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: radius.input, paddingHorizontal: 14, fontFamily: fonts.sans, fontSize: 16, color: colors.ink, backgroundColor: colors.white },
  checkRow: { flexDirection: 'row', gap: 12, paddingVertical: 10, alignItems: 'flex-start' },
  checkBox: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: colors.steel, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, marginTop: 1 },
  checkBoxOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  checkMark: { color: colors.cream, fontFamily: fonts.sansBold, fontSize: 15, lineHeight: 18 },
  checkTitle: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.navy },
  checkDetail: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginTop: 3, lineHeight: 18 },
  card: { backgroundColor: colors.white, borderRadius: radius.card + 6, padding: 18, borderWidth: 1, borderColor: 'rgba(12, 41, 64, 0.08)', marginBottom: 16, ...shadow },
  sectionTitle: { fontFamily: fonts.serif, fontSize: 22, color: colors.navy, marginBottom: 12 },
  eyebrow: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.8, textTransform: 'uppercase', color: colors.steel, marginBottom: 6 },
  message: { borderRadius: radius.tile, padding: 12, marginVertical: 8 },
  messageInfo: { backgroundColor: colors.frost },
  messageError: { backgroundColor: colors.errorBg },
  messageText: { fontFamily: fonts.sans, fontSize: 14, color: colors.navy, lineHeight: 20 },
  close: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, borderColor: colors.navy, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  closeText: { fontSize: 24, lineHeight: 26, color: colors.navy, fontFamily: fonts.sansMedium },
  tag: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.veganBg, marginTop: 4, marginRight: 4 },
  tagText: { fontFamily: fonts.sansBold, fontSize: 11, color: colors.veganText }
});
