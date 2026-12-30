import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import { validateClaim, fetchClaimConfig, submitClaim } from '../services/claimsApi';

const COLORS = {
  primary: '#0F7A4A',
  primaryDark: '#0B5E37',
  error: '#D32F2F',
  text: '#1A1A1A',
  textSecondary: '#666666',
  border: '#D0D0D0',
  background: '#F6F4EF',
  inputBg: '#FFFFFF',
};

const MIN_TOUCH_TARGET = 44;

interface ClaimForm {
  address: string;
  claimantName: string;
  email: string;
}

interface ValidationErrors {
  address?: string;
  claimantName?: string;
  email?: string;
}

export default function PropertyClaimScreen() {
  const [form, setForm] = useState<ClaimForm>({
    address: '',
    claimantName: '',
    email: '',
  });
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [price, setPrice] = useState<number>(9.99);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    fetchClaimConfig()
      .then((config) => {
        if (config?.price_cents != null) {
          setPrice(config.price_cents / 100);
        }
      })
      .catch(() => {
        // keep default $9.99
      });
  }, []);

  const handleChange = (field: keyof ClaimForm, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    // Clear error on change
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleSubmit = async () => {
    const result = validateClaim(form);
    if (result && Object.keys(result.errors).length > 0) {
      setErrors(result.errors as ValidationErrors);
      return;
    }
    setSubmitting(true);
    try {
      await submitClaim(form);
      setSubmitted(true);
    } catch {
      setErrors({ address: 'Submission failed. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const renderField = (label: string, field: keyof ClaimForm, placeholder: string, keyboardType?: 'default' | 'email-address') => (
    <View style={styles.fieldContainer}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, errors[field] && styles.inputError]}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textSecondary}
        value={form[field]}
        onChangeText={(value) => handleChange(field, value)}
        keyboardType={keyboardType}
        autoCapitalize="words"
        accessibilityLabel={label}
        accessibilityRole="textbox"
      />
      {errors[field] && (
        <Text style={styles.errorText} accessibilityLiveRegion="polite">
          {errors[field]}
        </Text>
      )}
    </View>
  );

  if (submitted) {
    return (
      <View style={styles.centeredContainer}>
        <Text style={styles.successText}>Claim submitted successfully.</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 34 : 0}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={styles.title}>Property Claim</Text>
        <Text style={styles.subtitle}>Enter your details to file a claim.</Text>

        {renderField('Property Address', 'address', '123 Main St, City, State', 'default')}
        {renderField('Claimant Name', 'claimantName', 'Full name', 'default')}
        {renderField('Email Address', 'email', 'you@example.com', 'email-address')}

        <View style={styles.priceContainer}>
          <Text style={styles.priceLabel}>Claim fee:</Text>
          <Text style={styles.priceValue}>${price.toFixed(2)}</Text>
        </View>

        <TouchableOpacity
          style={[
            styles.button,
            submitting && styles.buttonDisabled,
          ]}
          onPress={handleSubmit}
          disabled={submitting}
          activeOpacity={0.7}
          accessibilityLabel="Submit claim"
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>
            {submitting ? 'Submitting...' : 'Submit Claim'}
          </Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  card: {
    backgroundColor: COLORS.inputBg,
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
  },
  scrollContent: {
    padding: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 20,
  },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    padding: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginBottom: 24,
  },
  fieldContainer: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: COLORS.inputBg,
    minHeight: MIN_TOUCH_TARGET,
    color: COLORS.text,
  },
  inputError: {
    borderColor: COLORS.error,
  },
  errorText: {
    fontSize: 13,
    color: COLORS.error,
    marginTop: 4,
    minHeight: 18,
  },
  priceContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
    backgroundColor: COLORS.inputBg,
    borderRadius: 8,
    marginBottom: 24,
  },
  priceLabel: {
    fontSize: 16,
    color: COLORS.textSecondary,
  },
  priceValue: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.primary,
  },
  button: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
  },
  buttonDisabled: {
    backgroundColor: COLORS.primaryDark,
    opacity: 0.7,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '600',
  },
  successText: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.primary,
    textAlign: 'center',
  },
  successSubtext: {
    fontSize: 15,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 8,
  },
});
