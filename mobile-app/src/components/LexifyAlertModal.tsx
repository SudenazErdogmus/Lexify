import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Modal,
  Pressable,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

export type LexifyAlertVariant = 'warning' | 'danger' | 'info' | 'success';

interface LexifyAlertModalProps {
  visible: boolean;
  title: string;
  message: string;
  variant?: LexifyAlertVariant;
  icon?: keyof typeof Ionicons.glyphMap;
  confirmText?: string;
  cancelText?: string;
  confirmDestructive?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}

const VARIANT_STYLES: Record<
  LexifyAlertVariant,
  {
    accent: string;
    iconBg: string;
    borderColor: string;
    defaultIcon: keyof typeof Ionicons.glyphMap;
  }
> = {
  warning: {
    accent: '#FEF08A',
    iconBg: 'rgba(254, 240, 138, 0.16)',
    borderColor: 'rgba(254, 240, 138, 0.38)',
    defaultIcon: 'sparkles-outline',
  },
  danger: {
    accent: '#FDA4AF',
    iconBg: 'rgba(244, 63, 94, 0.18)',
    borderColor: 'rgba(244, 63, 94, 0.45)',
    defaultIcon: 'alert-circle-outline',
  },
  info: {
    accent: '#C4B5FD',
    iconBg: 'rgba(196, 181, 253, 0.18)',
    borderColor: 'rgba(196, 181, 253, 0.4)',
    defaultIcon: 'information-circle-outline',
  },
  success: {
    accent: '#86EFAC',
    iconBg: 'rgba(134, 239, 172, 0.16)',
    borderColor: 'rgba(134, 239, 172, 0.4)',
    defaultIcon: 'checkmark-circle-outline',
  },
};

export default function LexifyAlertModal({
  visible,
  title,
  message,
  variant = 'warning',
  icon,
  confirmText = 'Tamam',
  cancelText,
  confirmDestructive = false,
  onConfirm,
  onCancel,
}: LexifyAlertModalProps) {
  const theme = VARIANT_STYLES[variant];
  const resolvedIcon = icon || theme.defaultIcon;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel || onConfirm}
    >
      <Pressable
        style={styles.backdrop}
        onPress={cancelText && onCancel ? onCancel : undefined}
      >
        <Pressable style={styles.cardOuter} onPress={() => {}}>
          <BlurView
            intensity={75}
            tint="dark"
            style={[styles.card, { borderColor: theme.borderColor }]}
          >
            <LinearGradient
              colors={['rgba(46, 20, 82, 0.88)', 'rgba(20, 9, 38, 0.96)']}
              style={styles.cardInner}
            >
              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: theme.iconBg, borderColor: theme.borderColor },
                ]}
              >
                <Ionicons name={resolvedIcon} size={28} color={theme.accent} />
              </View>

              <Text style={styles.title}>{title}</Text>
              <Text style={styles.message}>{message}</Text>

              <View style={styles.buttonRow}>
                {cancelText ? (
                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={onCancel}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.cancelButtonText}>{cancelText}</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={[
                    styles.confirmButton,
                    confirmDestructive && styles.confirmButtonDestructive,
                  ]}
                  onPress={onConfirm}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.confirmButtonText,
                      confirmDestructive && styles.confirmButtonTextDestructive,
                    ]}
                  >
                    {confirmText}
                  </Text>
                </TouchableOpacity>
              </View>
            </LinearGradient>
          </BlurView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 4, 22, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
  },
  cardOuter: {
    width: '100%',
    maxWidth: 360,
  },
  card: {
    borderRadius: 26,
    borderWidth: 1.4,
    overflow: 'hidden',
  },
  cardInner: {
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: 'center',
  },
  iconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    color: '#FDF4FF',
    fontSize: 19,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: 0.2,
  },
  message: {
    color: '#DDD6FE',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 22,
  },
  buttonRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    color: '#DDD6FE',
    fontSize: 14,
    fontWeight: '700',
  },
  confirmButton: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButtonDestructive: {
    backgroundColor: 'rgba(244, 63, 94, 0.2)',
    borderWidth: 1.2,
    borderColor: '#FB7185',
  },
  confirmButtonText: {
    color: '#1E1B4B',
    fontSize: 14,
    fontWeight: 'bold',
  },
  confirmButtonTextDestructive: {
    color: '#FDA4AF',
  },
});