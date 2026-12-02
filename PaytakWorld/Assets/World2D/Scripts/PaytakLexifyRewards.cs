using System;
using System.Collections;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

public sealed partial class PaytakLexifySession
{
    [Serializable]
    public sealed class QuizQuestion
    {
        public int index;
        public string word;
        public string[] choices;
        public string question_token;
        public string source;
    }

    [Serializable]
    public sealed class RewardResult
    {
        public bool success;
        public string user_id;
        public string day;
        public string kind;
        public int index;
        public int gold = -1;
        public int awarded;
        public bool already_claimed;
        public int forest_mask;
        public int reading_mask;
        public int quiz_mask;
        public QuizQuestion[] questions;
        public string detail;
    }

    [Serializable]
    private sealed class RewardRequest
    {
        public string kind;
        public string day;
        public int index;
        public int answer;
        public string question_token;
    }

    public RewardResult RewardState { get; private set; }

    public void RefreshRewards()
    {
        if (!IsLinked || !WalletReady || IsLoading || IsPurchasing)
            return;

        StartCoroutine(RewardOperation(null, null));
    }

    public void ClaimReward(
        string kind, int index, int answer,
        Action<RewardResult, string> completed,
        string questionToken = "")
    {
        if (!IsLinked || !WalletReady || RewardState == null ||
            IsLoading || IsPurchasing)
        {
            completed?.Invoke(null, "Sunucu hazırlanıyor. Tekrar dene.");
            return;
        }

        var body = new RewardRequest
        {
            kind = kind,
            index = index,
            answer = answer,
            day = RewardState.day,
            question_token = questionToken ?? ""
        };

        StartCoroutine(RewardOperation(body, completed));
    }

    private static bool ValidQuestionDeck(QuizQuestion[] questions)
    {
        if (questions == null || questions.Length != 3)
            return false;

        for (int i = 0; i < 3; i++)
        {
            var q = questions[i];
            if (q == null || q.index != i ||
                string.IsNullOrWhiteSpace(q.word) ||
                string.IsNullOrWhiteSpace(q.question_token) ||
                q.choices == null || q.choices.Length != 3)
                return false;

            foreach (string choice in q.choices)
                if (string.IsNullOrWhiteSpace(choice)) return false;
        }
        return true;
    }

    private IEnumerator RewardOperation(
        RewardRequest body,
        Action<RewardResult, string> completed)
    {
        IsPurchasing = true;
        string url = apiBase + "/paytak/game/rewards/";

        using (var request = body == null
            ? UnityWebRequest.Get(url)
            : new UnityWebRequest(url, "POST"))
        {
            if (body != null)
            {
                request.uploadHandler = new UploadHandlerRaw(
                    Encoding.UTF8.GetBytes(JsonUtility.ToJson(body)));
                request.downloadHandler = new DownloadHandlerBuffer();
                request.SetRequestHeader("Content-Type", "application/json");
            }

            ConfigureRequest(request);
            UnityWebRequestAsyncOperation operation = null;
            try { operation = request.SendWebRequest(); }
            catch (Exception) { operation = null; }

            if (operation == null)
            {
                IsPurchasing = false;
                LastError = "Sunucu bağlantısı kurulamadı.";
                completed?.Invoke(null, LastError);
                yield break;
            }

            yield return operation;
            IsPurchasing = false;

            RewardResult data = null;
            try
            {
                data = JsonUtility.FromJson<RewardResult>(request.downloadHandler.text);
            }
            catch (Exception) { data = null; }

            bool valid = request.result == UnityWebRequest.Result.Success &&
                data != null && data.user_id == UserId && data.gold >= 0 &&
                !string.IsNullOrWhiteSpace(data.day) &&
                data.forest_mask >= 0 && data.forest_mask <= 7 &&
                data.reading_mask >= 0 && data.reading_mask <= 7 &&
                data.quiz_mask >= 0 && data.quiz_mask <= 7 &&
                ValidQuestionDeck(data.questions);

            if (valid && body != null)
            {
                valid = data.success && data.kind == body.kind &&
                    data.index == body.index && data.awarded >= 0;
            }

            if (!valid)
            {
                string error = data != null && !string.IsNullOrEmpty(data.detail)
                    ? data.detail : "Ödül doğrulanamadı.";

                if (request.responseCode == 401 || request.responseCode == 403)
                {
                    WalletReady = false;
                    RewardState = null;
                    error = "Oturum doğrulanamadı. Lexify'a dön.";
                }
                if (request.responseCode == 409)
                    RewardState = null;

                LastError = error;
                completed?.Invoke(null, error);
                yield break;
            }

            RewardState = data;
            ApplyWallet(data.gold, OwnedItems);
            completed?.Invoke(data, "");
        }
    }
}

public partial class PaytakWorld2DController
{
    private float nextRewardRefresh;
    private float nextForestReward;
    private PaytakLexifySession.RewardResult appliedRewardState;
    private string appliedRewardDay = "";
    private PaytakLexifySession.QuizQuestion[] lexifyQuizDeck;
    private string lexifyQuizDay = "";

    private bool UsesLexifyRewards()
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        return !devActive;
#else
        return false;
#endif
    }

    private void CaptureLexifyQuizDeck()
    {
        lexifyQuizDeck = null;
        lexifyQuizDay = "";
        if (!UsesLexifyRewards()) return;

        var session = PaytakLexifySession.Instance;
        var state = session != null ? session.RewardState : null;
        if (state == null || state.questions == null || state.questions.Length != 3)
            return;

        lexifyQuizDeck = state.questions;
        lexifyQuizDay = state.day;
    }

    private PaytakLexifySession.QuizQuestion CurrentLexifyQuizQuestion()
    {
        var session = PaytakLexifySession.Instance;
        var state = session != null ? session.RewardState : null;
        if (state == null) return null;

        // Keep the same choices and signed question while the panel is open.
        if (lexifyQuizDeck == null || lexifyQuizDay != state.day)
            CaptureLexifyQuizDeck();

        if (lexifyQuizDeck == null || quizIndex < 0 || quizIndex >= lexifyQuizDeck.Length)
            return null;
        return lexifyQuizDeck[quizIndex];
    }

    private void DrawLexifyQuizContent()
    {
        if (quizIndex >= 3)
        {
            GUI.Label(R(W/2-190,H/2-117,380,55),
                "Bugünkü üç ödül tamamlandı!", textStyle);
            return;
        }

        var question = CurrentLexifyQuizQuestion();
        if (question == null)
        {
            string message = PaytakLexifySession.LastError;
            GUI.Label(R(W/2-190,H/2-117,380,105),
                string.IsNullOrEmpty(message) ? "Kelimelerin hazırlanıyor..." : message,
                textStyle);
            return;
        }

        bool answered = (quizMask & (1 << quizIndex)) != 0;
        string source = question.source == "lexify" ? "Lexify kelimelerin" : "Örnek soru";
        var wordStyle = new GUIStyle(textStyle) {
            fontSize = Mathf.Max(10, Mathf.RoundToInt(15 * Unit)), wordWrap = true
        };
        GUI.Label(R(W/2-190,H/2-117,380,60),
            source + " · " + (quizIndex + 1) + "/3\n" + question.word,
            wordStyle);

        for (int i = 0; i < 3; i++)
        {
            if (quizChoice == i)
                GUI.color = answered ? new Color(.70f,.92f,.65f) : new Color(1f,.70f,.65f);

            var choiceStyle = new GUIStyle(buttonStyle) {
                wordWrap = true,
                fontSize = Mathf.Max(9, Mathf.RoundToInt((question.choices[i].Length > 50 ? 12 : 16) * Unit))
            };
            PaytakCozyTheme.DrawButton(QuizOption(i), question.choices[i], choiceStyle);
            GUI.color = Color.white;
        }
        GUI.Label(R(W/2-190,H/2+91,380,30),quizMessage,textStyle);
        if (answered) PaytakCozyTheme.DrawButton(QuizNext,"Sonraki",buttonStyle);
    }

    private void TickLexifyRewards()
    {
        if (!UsesLexifyRewards())
        {
            appliedRewardState = null;
            return;
        }

        var session = PaytakLexifySession.Instance;
        if (session == null) return;

        if (session.RewardState != null)
            ApplyLexifyRewardState(session.RewardState);

        if (Time.unscaledTime < nextRewardRefresh ||
            PaytakLexifySession.IsLoading || PaytakLexifySession.IsPurchasing)
            return;

        if (!PaytakLexifySession.WalletReady)
        {
            nextRewardRefresh = Time.unscaledTime + 5f;
            session.RefreshWallet();
            return;
        }

        nextRewardRefresh = Time.unscaledTime + (session.RewardState == null ? 5f : 30f);
        session.RefreshRewards();
    }

    private bool UseLexifyRewardMasks()
    {
        if (!UsesLexifyRewards()) return false;
        var session = PaytakLexifySession.Instance;
        var state = session != null ? session.RewardState : null;
        readingMask = state != null ? state.reading_mask : 0;
        quizMask = state != null ? state.quiz_mask : 0;
        return true;
    }

    private void ApplyLexifyRewardState(PaytakLexifySession.RewardResult state)
    {
        if (!UsesLexifyRewards() || state == null || appliedRewardState == state) return;

        bool newDay = appliedRewardDay != state.day;
        appliedRewardState = state;
        appliedRewardDay = state.day;
        gold = PaytakLexifySession.Gold;
        collected = state.forest_mask;
        readingMask = state.reading_mask;
        quizMask = state.quiz_mask;

        PaytakAccountPrefs.SetString(ReadingDayKey, state.day);
        PaytakAccountPrefs.SetString(QuizDayKey, state.day);
        PaytakAccountPrefs.SetInt(ReadingMaskKey, readingMask);
        PaytakAccountPrefs.SetInt(QuizMaskKey, quizMask);

        for (int i = 0; i < coins.Length; i++)
            if (coins[i]) coins[i].gameObject.SetActive(!atHome && (collected & (1 << i)) == 0);

        SaveEconomy();
        if (newDay && panel == "Hazine") OpenQuiz();
        if (VideoBusy) SyncVideoReadingCard();
    }

    private bool HandleLexifyReward(string kind, int index, int answer = -1)
    {
        if (!UsesLexifyRewards()) return false;
        if (kind == "forest" && Time.unscaledTime < nextForestReward) return true;

        var session = PaytakLexifySession.Instance;
        if (session == null || !PaytakLexifySession.WalletReady ||
            session.RewardState == null || PaytakLexifySession.IsLoading || PaytakLexifySession.IsPurchasing)
        {
            SetRewardMessage(kind, "Sunucu hazırlanıyor...");
            return true;
        }

        if (kind == "forest") nextForestReward = Time.unscaledTime + 3f;
        string questionToken = "";
        string questionDay = session.RewardState.day;
        if (kind == "quiz")
        {
            var question = CurrentLexifyQuizQuestion();
            if (question == null || question.index != index || answer < 0 || answer > 2)
            {
                quizMessage = "Soru hazırlanıyor...";
                return true;
            }
            questionToken = question.question_token;
            quizChoice = -1;
        }

        SetRewardMessage(kind,"Ödül doğrulanıyor...");
        session.ClaimReward(kind, index, answer, (result, error) =>
        {
            if (!this || devActive) return;
            if (result == null)
            {
                nextRewardRefresh = 0f;
                SetRewardMessage(kind,error);
                if (kind == "quiz" && quizIndex == index &&
                    lexifyQuizDay == questionDay && error != null && error.StartsWith("Yanlış cevap"))
                    quizChoice = answer;
                if (kind == "reading" && VideoBusy) SyncVideoReadingCard();
                return;
            }

            ApplyLexifyRewardState(result);
            string message = result.awarded > 0 ? "+" + result.awarded + " Altın" : "Bu ödül daha önce alındı.";
            if (polishHud) polishHud.Toast(message);
            if (kind == "quiz" && quizIndex == index && lexifyQuizDay == questionDay)
            {
                quizChoice = answer;
                quizMessage = message;
            }
            if (kind == "reading")
            {
                readingMessage = message;
                if (readingCard && readingIndex == index && routine == Routine.Reading)
                    FinishReadingPolish();
                if (VideoBusy) SyncVideoReadingCard();
            }
        }, questionToken);
        return true;
    }

    private void SetRewardMessage(string kind, string message)
    {
        if (kind == "reading") readingMessage = message;
        if (kind == "quiz") quizMessage = message;
    }
}
