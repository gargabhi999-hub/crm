import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

/**
 * Tracks the active soft keyboard height reliably on Android and iOS.
 */
export function useKeyboardHeight() {
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e?.endCoordinates?.height || 0;
      setKeyboardHeight(h);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return keyboardHeight;
}

/**
 * ScrollView that automatically keeps whichever TextInput is focused
 * clearly visible above the mobile soft keyboard on both Android & iOS,
 * without double-padding when Android resize mode already shrinks the viewport.
 */
export const KeyboardSafeScrollView = ({
  children,
  style,
  contentContainerStyle,
  extraScrollHeight = 28,
  refreshControl,
  ...rest
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  const scrollRef = useRef(null);
  const scrollOffsetRef = useRef(0);
  const containerBottomRef = useRef(windowHeight);
  const [extraSpacer, setExtraSpacer] = useState(0);

  const ensureFocusedInputVisible = useCallback(
    (kbHeight) => {
      if (!kbHeight || !scrollRef.current) return;

      const keyboardTop = windowHeight - kbHeight - 14;
      const focused = TextInput.State?.currentlyFocusedInput?.();

      const scrollNode = scrollRef.current;
      if (typeof scrollNode.measureInWindow === 'function') {
        scrollNode.measureInWindow((_sx, sy, _sw, sh) => {
          const scrollBottom = sy + sh;
          containerBottomRef.current = scrollBottom;
          const overlap = Math.max(0, scrollBottom - keyboardTop);
          setExtraSpacer(overlap > 0 ? overlap + 20 : 20);
        });
      }

      if (focused && typeof focused.measureInWindow === 'function') {
        setTimeout(() => {
          focused.measureInWindow((_fx, fy, _fw, fh) => {
            const inputBottom = fy + fh + extraScrollHeight;
            if (inputBottom > keyboardTop && scrollRef.current) {
              const delta = inputBottom - keyboardTop;
              scrollRef.current.scrollTo({
                y: Math.max(0, scrollOffsetRef.current + delta),
                animated: true,
              });
            }
          });
        }, 80);
      }
    },
    [windowHeight, extraScrollHeight]
  );

  useEffect(() => {
    if (keyboardHeight > 0) {
      ensureFocusedInputVisible(keyboardHeight);
    } else {
      setExtraSpacer(0);
    }
  }, [keyboardHeight, ensureFocusedInputVisible]);

  return (
    <ScrollView
      ref={scrollRef}
      style={style}
      contentContainerStyle={[
        contentContainerStyle,
        extraSpacer > 0 ? { paddingBottom: extraSpacer } : null,
      ]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      scrollEventThrottle={16}
      onScroll={(e) => {
        scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
      }}
      onTouchEnd={() => {
        if (keyboardHeight > 0) {
          setTimeout(() => ensureFocusedInputVisible(keyboardHeight), 90);
        }
      }}
      refreshControl={refreshControl}
      {...rest}
    >
      {children}
    </ScrollView>
  );
};

/**
 * Keyboard-safe wrapper for transparent bottom-sheet and centered Modal dialogs.
 * Android Dialog windows ignore activity softwareKeyboardLayoutMode, so this shifts
 * and bounds the sheet explicitly above the active keyboard height.
 */
export const KeyboardSafeModalSheet = ({
  children,
  overlayStyle,
  sheetStyle,
  maxHeightRatio = 0.88,
  scrollable = false,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();

  const availableHeight =
    keyboardHeight > 0
      ? Math.max(240, windowHeight - keyboardHeight - 44)
      : Math.round(windowHeight * maxHeightRatio);

  const androidBottomPad = Platform.OS === 'android' && keyboardHeight > 0 ? keyboardHeight + 6 : 0;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[
        overlayStyle,
        androidBottomPad > 0 ? { paddingBottom: androidBottomPad } : null,
      ]}
    >
      <View style={[sheetStyle, { maxHeight: availableHeight }]}>
        {scrollable ? (
          <KeyboardSafeScrollView showsVerticalScrollIndicator={false}>
            {children}
          </KeyboardSafeScrollView>
        ) : (
          children
        )}
      </View>
    </KeyboardAvoidingView>
  );
};
