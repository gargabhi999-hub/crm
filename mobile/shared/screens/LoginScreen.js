import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../contexts/AuthContext';
import { GradientButton } from '../components/UI';
import { COLORS, GRADIENTS } from '../theme';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ShieldAlert,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react-native';

const LoginScreen = ({ appTitle = 'Nexus CRM.', appBadge = 'WORKSPACE', logoSource }) => {
  const { login, forgotPassword } = useAuth();

  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setSuccessMsg('');
    setPassword('');
    setShowPass(false);
  };

  const handleLogin = async () => {
    setError('');
    setSuccessMsg('');
    if (!identifier.trim() || !password) {
      setError('Please enter both work email/username and password.');
      return;
    }
    setLoading(true);
    const res = await login(identifier.trim(), password);
    setLoading(false);
    if (!res.success) {
      setError(res.error);
    }
  };

  const handleForgot = async () => {
    setError('');
    setSuccessMsg('');
    if (!identifier.trim()) {
      setError('Please enter your registered email address.');
      return;
    }
    setLoading(true);
    const res = await forgotPassword(identifier.trim());
    setLoading(false);

    if (res.success) {
      setSuccessMsg(res.message);
    } else {
      setError(res.error);
    }
  };

  const cardHeading =
    mode === 'login' ? 'Workspace Access' : 'Reset Workspace Password';

  return (
    <LinearGradient
      colors={GRADIENTS.nexusBg}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.shell}
    >
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Top Brand Lockup */}
            <View style={styles.brandHeader}>
              {logoSource && (
                <Image source={logoSource} style={styles.logoImage} resizeMode="contain" />
              )}
              <Text style={styles.brandWordmark}>{appTitle}</Text>
              <View style={styles.appRolePill}>
                <Text style={styles.appRolePillText}>{appBadge}</Text>
              </View>
            </View>

            {/* Transparent Direct Form on Gradient (No White Container) */}
            <View style={styles.formContainer}>
              {mode !== 'login' && (
                <View style={styles.cardTopRow}>
                  <View style={styles.modePill}>
                    <Text style={styles.modePillText}>RECOVERY</Text>
                  </View>
                </View>
              )}

              {mode === 'forgot' ? (
                <>
                  <Text style={styles.cardTitle}>{cardHeading}</Text>
                  <Text style={styles.cardSubtitle}>
                    Enter your work email to receive a single-use password reset link.
                  </Text>
                </>
              ) : (
                <Text style={styles.loginSubtitle}>
                  Enter your authorized credentials to access your workspace.
                </Text>
              )}

              {!!error && (
                <View style={[styles.alertBox, { backgroundColor: 'rgba(239, 68, 68, 0.2)', borderColor: 'rgba(248, 113, 113, 0.55)' }]}>
                  <ShieldAlert size={16} color="#fca5a5" />
                  <Text style={[styles.alertText, { color: '#fee2e2' }]}>{error}</Text>
                </View>
              )}

              {!!successMsg && (
                <View style={[styles.alertBox, { backgroundColor: 'rgba(16, 185, 129, 0.2)', borderColor: 'rgba(52, 211, 153, 0.55)' }]}>
                  <CheckCircle2 size={16} color="#6ee7b7" />
                  <Text style={[styles.alertText, { color: '#d1fae5' }]}>{successMsg}</Text>
                </View>
              )}

              <View style={styles.fieldBlock}>
                <Text style={styles.label}>
                  {mode === 'login' ? 'WORK EMAIL / USERNAME' : 'WORK EMAIL'}
                </Text>
                <View style={styles.inputWrap}>
                  <Mail size={16} color="#67e8f9" style={styles.leftIcon} />
                  <TextInput
                    value={identifier}
                    onChangeText={setIdentifier}
                    placeholder="name@company.com"
                    placeholderTextColor="rgba(226, 232, 240, 0.52)"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    style={styles.input}
                    editable={!loading}
                  />
                </View>
              </View>

              {mode !== 'forgot' && (
                <View style={styles.fieldBlock}>
                  <View style={styles.labelRow}>
                    <Text style={styles.label}>PASSWORD</Text>
                    <TouchableOpacity onPress={() => switchMode('forgot')}>
                      <Text style={styles.inlineLink}>Forgot password?</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.inputWrap}>
                    <Lock size={16} color="#67e8f9" style={styles.leftIcon} />
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder="••••••••"
                      placeholderTextColor="rgba(226, 232, 240, 0.52)"
                      secureTextEntry={!showPass}
                      style={[styles.input, { paddingRight: 44 }]}
                      editable={!loading}
                    />
                    <TouchableOpacity
                      onPress={() => setShowPass((p) => !p)}
                      style={styles.eyeBtn}
                    >
                      {showPass ? <EyeOff size={17} color="#e0f2fe" /> : <Eye size={17} color="#cbd5e1" />}
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              <GradientButton
                title={mode === 'login' ? 'Enter Workspace' : 'Send Reset Link'}
                loading={loading}
                onPress={mode === 'login' ? handleLogin : handleForgot}
                style={{ marginTop: 10 }}
              />

              {mode === 'forgot' && (
                <TouchableOpacity onPress={() => switchMode('login')} style={styles.backRow}>
                  <ArrowLeft size={14} color="#67e8f9" />
                  <Text style={styles.switchLink}>Back to Login</Text>
                </TouchableOpacity>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  shell: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 18,
  },
  logoImage: {
    width: 140,
    height: 140,
    marginBottom: 8,
  },
  brandWordmark: {
    fontSize: 34,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: -0.6,
  },
  appRolePill: {
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  appRolePillText: {
    color: '#e0f2fe',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  formContainer: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    paddingHorizontal: 2,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  modePill: {
    backgroundColor: 'rgba(34, 211, 238, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 238, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  modePillText: {
    color: '#67e8f9',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  cardTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 13,
    color: 'rgba(226, 232, 240, 0.78)',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 20,
  },
  loginSubtitle: {
    fontSize: 13,
    color: 'rgba(224, 242, 254, 0.76)',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 22,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 15,
  },
  alertText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  fieldBlock: {
    marginBottom: 15,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: 10.5,
    fontWeight: '800',
    color: 'rgba(224, 242, 254, 0.92)',
    letterSpacing: 0.8,
    marginBottom: 7,
  },
  inlineLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#67e8f9',
    marginBottom: 7,
  },
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  leftIcon: {
    position: 'absolute',
    left: 14,
    zIndex: 2,
  },
  input: {
    height: 48,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: 12,
    paddingLeft: 42,
    paddingRight: 14,
    fontSize: 14.5,
    color: '#ffffff',
  },
  eyeBtn: {
    position: 'absolute',
    right: 10,
    padding: 6,
  },
  switchLink: {
    fontSize: 13,
    fontWeight: '700',
    color: '#67e8f9',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 16,
  },
});

export default LoginScreen;
