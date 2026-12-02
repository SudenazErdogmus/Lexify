import { AppState } from 'react-native';
import React, {
  useState,
  useEffect,
  useRef,
} from 'react';

import {
  NavigationContainer,
} from '@react-navigation/native';

import {
  createNativeStackNavigator,
} from '@react-navigation/native-stack';

import {
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';

import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Notifications from 'expo-notifications';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAccountStorage, clearAccountSession, syncAccountLibrary } from '../utils/accountStorage';

import {
  View,
  ActivityIndicator,
  Modal,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Alert,
  SafeAreaView,
} from 'react-native';

import WelcomeScreen from '../screens/WelcomeScreen';
import LoginScreen from '../screens/LoginScreen';
import LevelSelectionScreen from '../screens/LevelSelectionScreen';
import HomeScreen from '../screens/HomeScreen';
import PaytakScreen from '../screens/PaytakScreen';
import ResultScreen from '../screens/ResultScreen';
import DictionaryScreen from '../screens/DictionaryScreen';
import DailyRecordsScreen from '../screens/DailyRecordsScreen';
import FlashcardsScreen from '../screens/FlashcardsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import TextsScreen from '../screens/TextsScreen';
import UniversalVideoScreen from '../screens/UniversalVideoScreen';

import AdminDashboardScreen from '../screens/AdminDashboardScreen';


const API_URL = 'http://127.0.0.1:8000';


Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});


const Stack = createNativeStackNavigator();

const Tab = createBottomTabNavigator();


// ======================================================
// MAIN TABS
// ======================================================

function MainTabs({ navigation }: any) {
  const AsyncStorage = React.useMemo(() => createAccountStorage(), []);
  const accountWorkRef = useRef(false);
  const loggingOutRef = useRef(false);

  const isPracticeActiveRef = useRef(false);

  const abandonPracticeRef =
    useRef<(() => Promise<void>) | null>(null);

  const tabNavRef = useRef<any>(null);

  const [pendingLeave, setPendingLeave] =
    useState<{
      tabNav: any;
      target: string;
    } | null>(null);

  const [inAppBanner, setInAppBanner] =
    useState<string | null>(null);

  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [roleError, setRoleError] = useState(false);
  const [roleRetry, setRoleRetry] = useState(0);
  const [adminIdentity, setAdminIdentity] = useState({ username: "", email: "" });


  // ====================================================
  // ADMIN YETKI KONTROLU
  // ====================================================

  useEffect(() => {

    let mounted = true;

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      10000
    );

    const checkAdmin = async () => {

      try {

        const token =
          await AsyncStorage.getItem(
            'userToken'
          );

        if (!token) { if (mounted) setRoleError(true); return; }

        const response = await fetch(
          `${API_URL}/api/admin-panel/access/`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          }
        );

        if (response.status === 403) {
          try { await syncAccountLibrary(); }
          catch (error) { if (mounted) Alert.alert('Kütüphane senkronizasyonu', error instanceof Error ? error.message : 'Sunucuya aktarım tamamlanamadı. Yerel kayıtlar korunuyor.'); }
          if (mounted) setIsAdmin(false);
          return;
        }
        if (!response.ok) throw new Error('Yetki kontrolü başarısız.');
        const data = await response.json();
        if (mounted) {
          setAdminIdentity({ username: String(data.username || ''), email: String(data.email || '') });
          setIsAdmin(data.is_admin === true);
        }

      } catch {

        if (mounted) {
          setRoleError(true);
        }

      } finally {
        clearTimeout(timeout);
      }
    };

    void checkAdmin();

    return () => {
      mounted = false;
      clearTimeout(timeout);
      controller.abort();
    };

  }, [roleRetry]);


  // Record daily entry even when the player never opens the Paytak tab.
  useEffect(() => {
    if (isAdmin !== false) return;
    let active = true;
    let running = false;
    const controller = new AbortController();
    const refreshTasks = async () => {
      if (!active || running) return;
      running = true;
      try {
        const token = await AsyncStorage.getItem('userToken');
        if (!token || !active) return;
        await fetch(`${API_URL}/api/paytak/tasks/`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          signal: controller.signal,
        });
      } catch { /* Retry on the next foreground interval. */ }
      finally { running = false; }
    };
    void refreshTasks();
    const interval = setInterval(() => { if (AppState.currentState === 'active') void refreshTasks(); }, 60000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refreshTasks(); });
    return () => { active = false; controller.abort(); clearInterval(interval); subscription.remove(); };
  }, [isAdmin, AsyncStorage]);

  // ====================================================
  // MEVCUT BILDIRIM SISTEMI
  // ====================================================

  useEffect(() => {

    if (isAdmin !== false) return;
    Notifications.requestPermissionsAsync()
      .catch(() => {});

    const sub =
      Notifications.addNotificationResponseReceivedListener(
        () => {
          setInAppBanner(null);

          tabNavRef.current?.navigate(
            'Flashcards'
          );
        }
      );

    return () => sub.remove();

  }, [isAdmin]);


  useEffect(() => {

    if (isAdmin !== false) return;
    let active = true;
    const pollCompletion = setInterval(
      async () => {

        try {

          const isGeneratingFlag =
            await AsyncStorage.getItem(
              'lexifyGeneratingExtraSet'
            );

          if (!active || loggingOutRef.current || isGeneratingFlag !== 'true') {
            return;
          }

          const token =
            await AsyncStorage.getItem(
              'userToken'
            );

          if (!token) return;

          const res = await fetch(
            `${API_URL}/api/practice/deck/`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
              },
            }
          );

          if (!res.ok) return;

          const data = await res.json();

          if (
            !data.is_generating &&
            data.ready_notification?.ready
          ) {

            await AsyncStorage.setItem(
              'lexifyGeneratingExtraSet',
              'false'
            );

            if (!active || loggingOutRef.current) return;
            const msg =
              data.ready_notification.message ||
              'Ekstra flashcard setin hazır!';

            setInAppBanner(msg);

            await Notifications.scheduleNotificationAsync({
              content: {
                title: 'Lexify • Ekstra Set Hazır',
                body: msg,
                data: {
                  screen: 'Flashcards',
                },
              },
              trigger: null,
            }).catch(() => {});
          }

        } catch {
          // Sessiz yoksay.
        }

      },
      3000
    );

    return () => {
      active = false;
      clearInterval(pollCompletion);
    };

  }, [isAdmin]);


  // ====================================================
  // OTURUM VE NAVIGASYON
  // ====================================================

  const handleLogout = async () => {

    if (accountWorkRef.current) {
      throw new Error('Devam eden analiz tamamlanmadan çıkış yapılamaz.');
    }
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      if (isAdmin === false) {
        try { await syncAccountLibrary(); }
        catch (error) {
          const proceed = await new Promise<boolean>(resolve => Alert.alert(
            'Sunucuya aktarım tamamlanamadı',
            (error instanceof Error ? error.message : 'Bağlantı hatası.') + ' Cihazdaki kayıtlar silinmeyecek. Yine de çıkmak ister misin?',
            [{ text: 'Vazgeç', style: 'cancel', onPress: () => resolve(false) }, { text: 'Çıkış Yap', onPress: () => resolve(true) }],
            { cancelable: false }
          ));
          if (!proceed) { loggingOutRef.current = false; return; }
        }
      }
      await clearAccountSession();
      await Notifications.dismissAllNotificationsAsync().catch(() => {});
    } catch (error) {
      loggingOutRef.current = false;
      throw error;
    }

    isPracticeActiveRef.current = false;
    setIsAdmin(false);
    setInAppBanner(null);
    navigation.reset({
      index: 0,
      routes: [
        { name: 'Welcome' },
      ],
    });
  };


  const guardTabPress = ({
    navigation: tabNav,
    route,
  }: any) => ({

    tabPress: (e: any) => {

      const state = tabNav.getState();

      const currentRouteName =
        state.routes[state.index]?.name;

      if (
        currentRouteName === 'Flashcards' &&
        isPracticeActiveRef.current
      ) {

        e.preventDefault();

        setPendingLeave({
          tabNav,
          target: route.name,
        });
      }
    },
  });


  const confirmLeavePractice = async () => {

    if (pendingLeave) {

      isPracticeActiveRef.current = false;

      const { tabNav, target } =
        pendingLeave;

      setPendingLeave(null);

      if (abandonPracticeRef.current) {
        await abandonPracticeRef.current();
      }

      tabNav.navigate(target);
    }
  };


  const requestLogout = () => {
    Alert.alert('Çıkış Yap', 'Oturum kapatılsın mı? Kayıtların silinmez.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Çıkış Yap', style: 'destructive', onPress: () => { void handleLogout().catch(() => Alert.alert('Hata', 'Oturum kapatılamadı.')); } },
    ]);
  };

  if (isAdmin === null) {
    return <SafeAreaView style={{ flex: 1, backgroundColor: '#130B29', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 18 }}>
      {roleError ? <>
        <Text style={{ color: '#FDF4FF', textAlign: 'center' }}>Oturum yetkisi doğrulanamadı.</Text>
        <TouchableOpacity onPress={() => { setRoleError(false); setRoleRetry(v => v + 1); }}><Text style={{ color: '#FEF08A' }}>Tekrar Dene</Text></TouchableOpacity>
        <TouchableOpacity onPress={requestLogout}><Text style={{ color: '#FDA4AF' }}>Çıkış Yap</Text></TouchableOpacity>
      </> : <ActivityIndicator size="large" color="#FEF08A" />}
    </SafeAreaView>;
  }

  if (isAdmin) {
    return <Tab.Navigator key="admin" initialRouteName="AdminDashboard" screenOptions={{
      headerShown: false,
      tabBarStyle: { backgroundColor: '#130B29', height: 64, paddingTop: 6, paddingBottom: 8 },
      tabBarActiveTintColor: '#FEF08A', tabBarInactiveTintColor: '#94A3B8',
    }}>
      <Tab.Screen name="AdminDashboard" component={AdminDashboardScreen} options={{ tabBarLabel: 'Yönetim', tabBarIcon: ({color,size}) => <Ionicons name="shield-checkmark-outline" color={color} size={size} /> }} />
      <Tab.Screen name="Home" options={{ tabBarLabel: 'Hesabım', tabBarIcon: ({color,size}) => <Ionicons name="person-circle-outline" color={color} size={size} /> }}>
        {() => <SafeAreaView style={{ flex: 1, backgroundColor: '#130B29', padding: 24, paddingTop: 48 }}>
          <Text style={{ color: '#FDF4FF', fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 24 }}>Yönetici Hesabım</Text>
          <View style={{ backgroundColor: '#302047', padding: 22, borderRadius: 22, gap: 12 }}>
            <Ionicons name="shield-checkmark" size={40} color="#FEF08A" />
            <Text style={{ color: '#FEF08A', fontWeight: 'bold', fontSize: 18 }}>Yönetici</Text>
            <Text style={{ color: '#FDF4FF', fontSize: 17 }}>{adminIdentity.username}</Text>
            <Text style={{ color: '#C4B5FD' }}>{adminIdentity.email}</Text>
            <Text style={{ color: '#C4B5FD' }}>Yönetim erişimi doğrulandı.</Text>
          </View>
          <TouchableOpacity onPress={requestLogout} style={{ marginTop: 24, backgroundColor: '#42203D', padding: 16, borderRadius: 16, flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
            <Ionicons name="log-out-outline" size={21} color="#FDA4AF" /><Text style={{ color: '#FDA4AF', fontWeight: 'bold' }}>Çıkış Yap</Text>
          </TouchableOpacity>
        </SafeAreaView>}
      </Tab.Screen>
    </Tab.Navigator>;
  }

  return (
    <>

      <Tab.Navigator

        screenListeners={({
          navigation: tabNav,
        }) => {

          tabNavRef.current = tabNav;

          return {};
        }}

        screenOptions={({ route }) => ({

          headerShown: false,

          tabBarStyle: {
            backgroundColor: '#130B29',
            borderTopWidth: 1,
            borderTopColor:
              'rgba(254, 240, 138, 0.12)',
            paddingBottom: 8,
            paddingTop: 6,
            height: 64,
          },



          tabBarActiveTintColor:
            '#FEF08A',

          tabBarInactiveTintColor:
            '#94A3B8',

          tabBarIcon: ({
            focused,
            color,
            size,
          }) => {

            let iconName;

            if (route.name === 'Home') {

              iconName = focused
                ? 'home'
                : 'home-outline';

            } else if (
              route.name === 'Dictionary'
            ) {

              iconName = focused
                ? 'book'
                : 'book-outline';

            } else if (
              route.name === 'Flashcards'
            ) {

              iconName = focused
                ? 'layers'
                : 'layers-outline';

            } else if (route.name === 'Paytak') {
              iconName = focused ? 'game-controller' : 'game-controller-outline';
            } else if (
              route.name === 'Profile'
            ) {

              iconName = focused
                ? 'person'
                : 'person-outline';

            } else if (
              route.name === 'Texts'
            ) {

              iconName = focused
                ? 'document-text'
                : 'document-text-outline';

            } else if (
              route.name === 'AdminDashboard'
            ) {

              iconName = focused
                ? 'shield-checkmark'
                : 'shield-checkmark-outline';

            } else {
              iconName = 'ellipse-outline';
            }

            return (
              <Ionicons
                name={iconName as any}
                size={size}
                color={color}
              />
            );
          },
        })}
      >

        <Tab.Screen
          name="Home"
          options={{
            tabBarLabel: 'Ana Sayfa',
          }}
          listeners={guardTabPress}
        >
          {(props) => (
            <HomeScreen
              {...props}
              onAccountWorkChange={(busy: boolean) => { accountWorkRef.current = busy; }}
              onLogout={handleLogout}
            />
          )}
        </Tab.Screen>


        <Tab.Screen
          name="Dictionary"
          component={DictionaryScreen}
          options={{
            tabBarLabel: 'Sözlüğüm',
          }}
          listeners={guardTabPress}
        />


        <Tab.Screen
          name="Texts"
          component={TextsScreen}
          options={{
            tabBarLabel: 'Metinlerim',
          }}
          listeners={guardTabPress}
        />


        <Tab.Screen
          name="Flashcards"
          options={{
            tabBarLabel: 'Kartlar',
          }}
        >
          {(props) => (
            <FlashcardsScreen
              {...props}

              onPracticeStateChange={(
                active: boolean
              ) => {

                isPracticeActiveRef.current =
                  active;
              }}

              registerAbandonHandler={(
                fn: () => Promise<void>
              ) => {

                abandonPracticeRef.current =
                  fn;
              }}
            />
          )}
        </Tab.Screen>


        <Tab.Screen name="Paytak" component={PaytakScreen} options={{tabBarLabel: 'Paytak'}} listeners={guardTabPress} />

        <Tab.Screen
          name="Profile"
          options={{
            tabBarLabel: 'Profil',
          }}
          listeners={guardTabPress}
        >
          {(props) => (
            <ProfileScreen
              {...props}
              onLogout={handleLogout}
            />
          )}
        </Tab.Screen>


      </Tab.Navigator>


      {/* EKSTRA FLASHCARD SETI BILDIRIMI */}

      {inAppBanner ? (

        <TouchableOpacity
          style={styles.topBanner}
          activeOpacity={0.9}

          onPress={() => {

            setInAppBanner(null);

            tabNavRef.current?.navigate(
              'Flashcards'
            );
          }}
        >

          <View style={styles.bannerIconWrap}>
            <Ionicons
              name="notifications"
              size={18}
              color="#1E1B4B"
            />
          </View>

          <View style={{ flex: 1 }}>

            <Text style={styles.bannerTitle}>
              Ekstra Set Hazır
            </Text>

            <Text style={styles.bannerText}>
              {inAppBanner} Kartlara gitmek için dokun.
            </Text>

          </View>

          <TouchableOpacity
            onPress={() =>
              setInAppBanner(null)
            }
            hitSlop={{
              top: 8,
              bottom: 8,
              left: 8,
              right: 8,
            }}
          >
            <Ionicons
              name="close"
              size={18}
              color="#C4B5FD"
            />
          </TouchableOpacity>

        </TouchableOpacity>

      ) : null}


      {/* FLASHCARD OTURUMUNDAN CIKIS UYARISI */}

      <Modal
        visible={!!pendingLeave}
        transparent
        animationType="fade"
        onRequestClose={() =>
          setPendingLeave(null)
        }
      >

        <View style={styles.modalBackdrop}>

          <BlurView
            intensity={60}
            tint="dark"
            style={styles.modalCard}
          >

            <View style={styles.modalIconCircle}>
              <Ionicons
                name="warning-outline"
                size={28}
                color="#FEF08A"
              />
            </View>

            <Text style={styles.modalTitle}>
              Oturumdan Çıkılsın mı?
            </Text>

            <Text style={styles.modalMessage}>
              Çıkarsan bu oturum kapanır ama
              setin ertesi gün yenilenene kadar
              listede kalır; istediğin zaman
              tekrar çözebilirsin.
            </Text>

            <View style={styles.modalActions}>

              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() =>
                  setPendingLeave(null)
                }
                activeOpacity={0.85}
              >
                <Text style={styles.cancelBtnText}>
                  Devam Et
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmBtn}
                onPress={confirmLeavePractice}
                activeOpacity={0.85}
              >
                <Text style={styles.confirmBtnText}>
                  Çık
                </Text>
              </TouchableOpacity>

            </View>

          </BlurView>

        </View>

      </Modal>

    </>
  );
}


// ======================================================
// APP NAVIGATOR
// ======================================================

export default function AppNavigator() {

  const [isLoading, setIsLoading] =
    useState(true);

  const [initialRoute, setInitialRoute] =
    useState('Welcome');


  useEffect(() => {

    const checkAuthAndLevel = async () => {

      try {

        const token =
          await AsyncStorage.getItem(
            'userToken'
          );

        const level =
          await AsyncStorage.getItem(
            'userLevel'
          );

        if (token && level) {

          setInitialRoute('MainApp');

        } else if (token) {

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          try {
            const response = await fetch(`${API_URL}/api/admin-panel/access/`, {
              headers: { Authorization: `Bearer ${token}` },
              signal: controller.signal,
            });
            const data = response.ok ? await response.json() : null;
            setInitialRoute(data?.is_admin === true ? 'MainApp' : 'LevelSelection');
          } catch {
            setInitialRoute('LevelSelection');
          } finally {
            clearTimeout(timer);
          }

        } else {

          setInitialRoute('Welcome');
        }

      } catch (e) {

        console.error(
          'Oturum veya seviye okunamadı',
          e
        );

      } finally {

        setIsLoading(false);
      }
    };

    void checkAuthAndLevel();

  }, []);


  if (isLoading) {

    return (
      <View style={{
        flex: 1,
        backgroundColor: '#130B29',
        justifyContent: 'center',
        alignItems: 'center',
      }}>
        <ActivityIndicator
          size="large"
          color="#FEF08A"
        />
      </View>
    );
  }


  return (

    <NavigationContainer>

      <Stack.Navigator
        initialRouteName={initialRoute}
        screenOptions={{
          headerShown: false,
        }}
      >

        <Stack.Screen
          name="Welcome"
          component={WelcomeScreen}
        />

        <Stack.Screen
          name="Login"
          component={LoginScreen}
        />

        <Stack.Screen
          name="LevelSelection"
          component={LevelSelectionScreen}
        />

        <Stack.Screen
          name="MainApp"
          component={MainTabs}
        />

        <Stack.Screen
          name="DailyRecords"
          component={DailyRecordsScreen}
        />

        <Stack.Screen
          name="Result"
          component={ResultScreen}
        />

        <Stack.Screen
          name="UniversalVideo"
          component={UniversalVideoScreen}
        />

      </Stack.Navigator>

    </NavigationContainer>
  );
}


// ======================================================
// MEVCUT TASARIM STILLERI
// ======================================================

const styles = StyleSheet.create({

  topBanner: {
    position: 'absolute',
    top: Platform.OS === 'android'
      ? 42 : 52,
    left: 16,
    right: 16,
    zIndex: 99,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor:
      'rgba(28, 14, 52, 0.96)',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#FEF08A',
  },

  bannerIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FEF08A',
    alignItems: 'center',
    justifyContent: 'center',
  },

  bannerTitle: {
    color: '#FEF08A',
    fontSize: 13,
    fontWeight: 'bold',
  },

  bannerText: {
    color: '#FDF4FF',
    fontSize: 12,
    marginTop: 2,
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor:
      'rgba(12, 5, 24, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },

  modalCard: {
    width: '100%',
    backgroundColor:
      'rgba(30, 15, 55, 0.94)',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor:
      'rgba(254, 240, 138, 0.35)',
    overflow: 'hidden',
  },

  modalIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor:
      'rgba(254, 240, 138, 0.14)',
    borderWidth: 1,
    borderColor:
      'rgba(254, 240, 138, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },

  modalTitle: {
    color: '#FDF4FF',
    fontSize: 19,
    fontWeight: 'bold',
    marginBottom: 8,
    textAlign: 'center',
  },

  modalMessage: {
    color: '#C4B5FD',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: 22,
  },

  modalActions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },

  cancelBtn: {
    flex: 1,
    backgroundColor: '#FEF08A',
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },

  cancelBtnText: {
    color: '#1E1B4B',
    fontSize: 15,
    fontWeight: 'bold',
  },

  confirmBtn: {
    flex: 1,
    backgroundColor:
      'rgba(244, 63, 94, 0.22)',
    borderWidth: 1,
    borderColor:
      'rgba(253, 164, 175, 0.45)',
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },

  confirmBtnText: {
    color: '#FDA4AF',
    fontSize: 15,
    fontWeight: 'bold',
  },

});