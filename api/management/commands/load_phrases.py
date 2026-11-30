import re
from collections import Counter

import nltk
from nltk.corpus import wordnet as wn

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from api.models import CEFRWord, GlobalAnalyzedText, PhraseEntry

try:
    import eng_to_ipa as ipa
except ImportError:
    ipa = None


LEVEL_ORDER = {
    "A1": 1,
    "A2": 2,
    "B1": 3,
    "B2": 4,
    "C1": 5,
    "C2": 6,
}

# 2 kelimelik gerçek phrasal verb parçacıkları (salt edatlı fiilleri dışlar: think of, look like, wait for vb.)
CORE_ADVERBIAL_PARTICLES = {
    "about", "across", "ahead", "along", "apart",
    "around", "aside", "away", "back", "by",
    "down", "forth", "forward", "in", "into",
    "off", "on", "onto", "out", "over",
    "round", "through", "together", "under", "up",
}

# 3 kelimelik phrasal verb'lerin son kelimesi (put up with, run out of, come up with vb.)
PREPOSITION_ENDINGS = {
    "about", "against", "at", "for", "from",
    "in", "into", "of", "on", "over",
    "to", "with",
}

SEPARABLE_PARTICLES = {
    "about", "along", "apart", "around", "aside",
    "away", "back", "down", "forth", "forward",
    "in", "off", "on", "out", "over", "round",
    "through", "together", "up",
}

# WordNet'te otomatik phrasal verb başı olarak alınmayacak yardımcı / bağ fiiller
EXCLUDED_VERB_HEADS = {
    "be", "have", "do", "can", "could",
    "may", "might", "must", "shall", "should",
    "will", "would", "ought", "seem", "appear",
    "become",
}

# Deyim başlangıcı olamayacak bağlaçlar
EXCLUDED_IDIOM_STARTERS = {
    "and", "or", "but", "nor", "yet", "so", "because", "although", "if",
}

# Deyim veya phrasal verb olmayan temel bağlaç, edat öbeği ve sıradan eşdizimler
EXCLUDED_PHRASES = {
    "a lot", "agree with", "aim at", "and so", "and then", "argue with",
    "arrive at", "as if", "as well", "ask for", "at all", "at first",
    "at last", "at least", "at most", "at once", "at risk", "be able",
    "be in", "be like", "be off", "be on", "be out", "be over", "be up",
    "believe in", "belong to", "by chance", "by now", "care for",
    "come from", "compare with", "consist in", "consist of", "deal in",
    "depend upon", "differ from", "dream about", "dream of", "even if",
    "even though", "feel like", "for example", "for instance", "get to",
    "go to", "going to", "have to", "hear about", "hear from", "hear of",
    "in addition", "in advance", "in case", "in fact", "in front",
    "in general", "in line", "in order", "in particular", "in time",
    "just now", "kind of", "know about", "know of", "laugh at",
    "learn about", "listen to", "look at", "look like", "lots of",
    "more or less", "need to", "not only", "of course", "on time",
    "out of", "out of control", "over there", "participate in", "pay for",
    "point at", "prevent from", "protect from", "remind of", "result from",
    "right now", "seem like", "shout at", "smile at", "so far", "sort of",
    "sound like", "speak to", "stare at", "succeed in", "such as",
    "suffer from", "talk about", "talk of", "talk to", "think about",
    "think of", "try to", "under pressure", "up to", "used to",
    "wait for", "want to",
}

TRANSITIVE_FRAMES = {
    8, 9, 10, 11, 12, 14, 15, 16,
    17, 18, 19, 20, 21, 22, 23,
    24, 25, 26, 30, 31,
}

IDIOM_MARKERS = re.compile(
    r"\b(?:idiom|idiomatic|figurative|figuratively|"
    r"metaphorical|metaphorically|proverb|"
    r"colloquial expression|informal expression)\b",
    re.IGNORECASE,
)

VALID_PHRASE = re.compile(
    r"^[a-z]+(?:'[a-z]+)*(?: [a-z]+(?:'[a-z]+)*)+$"
)


# Format:
# expression | estimated CEFR | Turkish meaning | English definition

PHRASAL_SEED = """
act out|B2|canlandırmak; dışa vurmak|to perform or express emotions through actions
add up|B2|mantıklı gelmek; toplanmak|to make sense or calculate a total
ask out|B1|buluşmaya davet etmek|to invite someone on a date
back down|C1|geri adım atmak|to withdraw a demand or stop arguing
back off|B2|geri çekilmek, uzaklaşmak|to move away or stop interfering
back up|B2|desteklemek; yedeklemek|to support someone or make a copy of data
blow up|B2|patlamak; aniden öfkelenmek|to explode or suddenly become very angry
boil down to|C1|özü bir şeye dayanmak|to be reducible to a central point
break down|B2|bozulmak; parçalara ayırmak|to stop working or divide into smaller parts
break into|B2|zorla girmek; aniden başlamak|to enter illegally or suddenly start doing something
break out|B2|patlak vermek; kaçmak|to start suddenly or escape
break up|B1|ayrılmak; dağılmak|to end a relationship or disperse
bring about|C1|sebep olmak, yol açmak|to cause something to happen
bring back|B1|geri getirmek; anımsatmak|to return something or cause memories to return
bring down|B2|düşürmek; devirmek|to reduce or cause to fall
bring in|B2|getirmek, dahil etmek|to introduce or involve something
bring up|B2|gündeme getirmek; yetiştirmek|to mention a topic or raise a child
brush off|C1|geçiştirmek, önemsememek|to dismiss someone or something casually
brush up on|C1|bilgilerini tazelemek|to improve knowledge previously learned
build up|B2|biriktirmek, giderek artırmak|to gradually increase or strengthen
burn out|B2|tükenmek, aşırı yorulmak|to become exhausted from overwork or stress
call back|A2|geri aramak|to return a telephone call
call off|B2|iptal etmek|to cancel a planned event
calm down|B1|sakinleşmek, yatışmak|to become less upset, angry, or excited
carry on|B1|devam etmek|to continue doing something
carry out|B2|yürütmek, gerçekleştirmek|to perform or complete a task
catch on|B2|popülerleşmek; kavramak|to become popular or finally understand
catch up|B2|yetişmek, arayı kapatmak|to reach the same level or standard
check in|A2|giriş işlemi yapmak|to register at a hotel or airport
check out|B1|incelemek, göz atmak; çıkış yapmak|to examine something or leave a hotel
clean up|A2|temizlemek, toparlamak|to make a place clean and tidy
clear up|B2|açıklığa kavuşturmak; düzelmek|to explain, tidy, or improve
come across|B2|tesadüfen karşılaşmak|to find or meet by chance
come along|B2|gelişmek; eşlik etmek|to make progress or accompany someone
come apart|B2|parçalanmak, ayrılmak|to break into pieces
come back|A2|geri gelmek|to return to a place
come down to|C1|sonuçta bir şeye bağlı olmak|to be essentially a matter of something
come out|B1|ortaya çıkmak; yayımlanmak|to become known or be published
come up|B2|gündeme gelmek, ortaya çıkmak|to arise or be mentioned
come up with|B2|fikir bulmak, ortaya atmak|to think of an idea or plan
count on|B2|güvenmek, bel bağlamak|to rely on someone or something
cross out|B1|üstünü çizmek|to mark written text for removal
cut back|B2|kısmak, azaltmak|to reduce spending or consumption
cut down|B1|kesmek, azaltmak|to reduce an amount or cut something down
cut down on|B2|azaltmak|to reduce the amount of something
cut off|B2|kesmek, bağlantıyı koparmak|to disconnect or interrupt
deal with|B1|başa çıkmak, ilgilenmek|to handle or manage a situation
depend on|B1|bağlı olmak, güvenmek|to rely on or be determined by
die down|C1|yatışmak, azalmak|to gradually become less strong or loud
die out|B2|nesli tükenmek, yok olmak|to become extinct or disappear completely
do without|B2|olmadan idare etmek|to manage without having something
draw on|C1|yararlanmak, faydalanmak|to use experience, knowledge, or resources
drop by|B2|uğramak|to visit briefly without an appointment
drop off|B2|bırakmak; uyuyakalmak; azalmak|to deliver, fall asleep, or decrease
drop out|B2|okulu veya yarışı bırakmak|to leave an activity before finishing
eat out|A2|dışarıda yemek yemek|to eat at a restaurant
eke out|C2|kıt kaynakla geçinmek|to make limited resources last
end up|B2|sonunda bir durumda olmak|to finally be in a particular place or situation
face up to|C1|yüzleşmek, kabullenmek|to accept and deal with a difficult reality
fade away|B2|solup gitmek, giderek kaybolmak|to gradually disappear or weaken
fall apart|B2|dağılmak, parçalanmak|to break into pieces or fail completely
fall behind|B2|geri kalmak|to fail to keep pace with others
fall for|B2|kanmak; âşık olmak|to be tricked or fall in love
fall out|B2|bozuşmak, tartışmak|to argue and stop being friendly
ferret out|C2|araştırıp ortaya çıkarmak|to discover hidden information by searching
figure out|B1|çözmek, anlamak|to understand or solve something
fight back|B2|karşılık vermek, direnmek|to resist or retaliate
fill in|B1|doldurmak; bilgilendirmek|to complete a form or give someone information
fill out|B1|form doldurmak|to complete the required information on a form
find out|B1|öğrenmek, keşfetmek|to discover a fact or piece of information
flesh out|C1|ayrıntılandırmak|to add substance or detail to an idea
fob off|C2|başından savmak|to dismiss someone with an excuse
focus on|B1|odaklanmak|to give all your attention to something
freak out|B2|paniklemek, çıldırmak|to become extremely anxious, scared, or excited
gear up|C1|hazırlanmak|to prepare for an important activity or event
get along|B1|iyi geçinmek|to have a friendly relationship
get away|B1|kaçmak, uzaklaşmak|to escape or go on a short break
get away with|B2|yanına kâr kalmak, paçayı kurtarmak|to escape blame or punishment
get by|B2|geçinmek, idare etmek|to manage to survive or cope
get in|A2|içeri girmek, varmak|to enter a vehicle or arrive
get off|A2|inmek|to leave a vehicle
get on|A2|binmek; iyi geçinmek|to board a vehicle or have a good relationship
get out|A2|dışarı çıkmak|to leave an enclosed place
get over|B2|atlatmak, üstesinden gelmek|to recover from an illness or difficulty
get rid of|B2|kurtulmak|to remove something unwanted
get through|B2|atlatmak; ulaşmak|to survive a difficult period or reach by phone
get up|A2|yataktan kalkmak, ayağa kalkmak|to rise from bed or a seated position
give away|B2|bedava vermek; sırrı ele vermek|to donate or accidentally reveal a secret
give in|B2|teslim olmak, boyun eğmek|to finally agree or stop resisting
give off|B2|yaymak|to emit light, heat, or a smell
give up|B1|vazgeçmek, bırakmak|to stop trying to do something
gloss over|C1|üstünkörü geçmek|to avoid discussing unpleasant details
go ahead|B1|devam etmek, buyurmak|to proceed or start doing something
go back|A2|geri dönmek|to return to a previous place
go off|B2|çalmak; patlamak; bozulmak|to ring, explode, or spoil
go on|B1|devam etmek; olup bitmek|to continue or happen
go out|A2|dışarı çıkmak|to leave home for a social activity
go over|B2|gözden geçirmek|to examine or review carefully
go through|B2|yaşamak, geçirmek; incelemek|to experience a difficulty or examine carefully
grow up|A2|büyümek, yetişmek|to mature into an adult
hand in|B1|teslim etmek|to submit work or documents
hand over|B2|devretmek, teslim etmek|to give control or possession to someone else
hang out|B1|takılmak, vakit geçirmek|to spend time relaxing with friends
hang up|B1|telefonu kapatmak|to end a telephone conversation
hold back|B2|kendini tutmak; engellemek|to restrain emotions or prevent progress
hold on|B1|beklemek, tutunmak|to wait a short time or grip tightly
hold up|B2|geciktirmek; ayakta tutmak|to delay or support something
hurry up|A2|acele etmek|to move or act more quickly
iron out|C1|sorunları gidermek|to resolve remaining problems
keep on|B1|devam etmek, sürdürmek|to continue doing something repeatedly
keep up|B2|sürdürmek, hızını korumak|to maintain a pace or level
keep up with|B2|ayak uydurmak|to stay at the same level or speed
kick in|C1|etkisini göstermeye başlamak|to begin to take effect or operate
lay off|B2|işten çıkarmak|to dismiss employees due to lack of work
lay out|B2|düzenlemek, açıkça ortaya koymak|to arrange or explain clearly
lead to|B2|yol açmak, sebep olmak|to cause something to happen
leave out|B1|dışarıda bırakmak, atlamak|to omit someone or something
let down|B2|hayal kırıklığına uğratmak|to disappoint someone
let go|B2|bırakmak, salıvermek|to release or stop holding onto something
line up|B2|sıraya girmek, sıraya dizmek|to form a queue or arrange in a row
live up to|C1|beklentileri karşılamak|to be as good as expected
log in|A2|oturum açmak|to access a computer system with credentials
log out|A2|oturumu kapatmak|to exit a computer session
look after|B1|ilgilenmek, bakmak|to take care of someone or something
look back|B2|geriye dönüp bakmak|to think about the past
look down on|B2|küçümsemek, tepeden bakmak|to consider someone inferior
look for|A2|aramak|to try to find someone or something
look forward to|B1|dört gözle beklemek|to feel excited about something in the future
look into|B2|araştırmak, incelemek|to investigate or examine a matter
look out|B1|dikkat etmek|to watch carefully for danger
look up|B1|sözlükte veya internette aramak|to search for information
look up to|B2|saygı duymak, örnek almak|to admire and respect someone
make out|B2|seçmek, zar zor anlamak|to manage to see, hear, or understand
make up|B2|uydurmak; oluşturmak; barışmak|to invent, constitute, or reconcile
make up for|B2|telafi etmek|to compensate for something lost or bad
move on|B2|yoluna devam etmek|to leave the past behind or start something new
mull over|C1|uzun uzun düşünmek|to consider something carefully over time
open up|B2|içini dökmek, açılmak|to share personal feelings or create opportunities
pass away|B2|vefat etmek|to die, expressed politely
pass on|B2|aktarmak, iletmek; pas geçmek|to transmit to someone else or decline
pass out|B2|bayılmak; dağıtmak|to lose consciousness or distribute something
pay off|B2|karşılığını vermek; borcu bitirmek|to produce good results or finish paying a debt
peter out|C2|giderek sönmek|to gradually diminish and end
phase out|C1|aşamalı olarak kaldırmak|to gradually discontinue something
pick out|B2|seçip ayırmak|to choose carefully from a group
pick up|B1|almak; öğrenmek; toparlanmak|to lift, collect, or learn informally
point out|B2|belirtmek, dikkat çekmek|to direct attention to something
pull off|C1|başarmak, üstesinden gelmek|to succeed in doing something difficult
pull over|B2|aracı kenara çekmek|to drive to the side of the road and stop
put away|B1|yerine kaldırmak|to return something to its proper place
put down|B1|yere bırakmak; küçümsemek|to place something down or criticize someone
put off|B2|ertelemek; soğutmak|to postpone or discourage
put on|A2|giymek, takmak|to place clothing or accessories on the body
put out|B2|söndürmek; yayımlamak|to extinguish a fire or publish
put together|B2|bir araya getirmek, birleştirmek|to assemble or organize parts into a whole
put up with|C1|katlanmak, tahammül etmek|to tolerate something unpleasant
reach out|B2|iletişime geçmek|to initiate contact or offer support
rely on|B2|güvenmek, bel bağlamak|to depend on with trust
result in|B2|ile sonuçlanmak|to cause a particular outcome
rule out|C1|olasılık dışı bırakmak, elemek|to exclude as a possibility
run away|B1|kaçıp gitmek|to flee or escape
run into|B2|tesadüfen karşılaşmak|to meet unexpectedly or encounter a problem
run out of|B1|tükenmek, bitmek|to have none left of something
set off|B2|yola çıkmak; tetiklemek|to begin a journey or trigger a reaction
set out|B2|yola koyulmak; amaçlamak|to start a journey or intend to achieve something
set up|B1|kurmak, ayarlamak|to establish or arrange something
settle down|B2|durulmak, yerleşmek|to become calm or establish a stable life
show off|B2|gösteriş yapmak|to boast or try to impress others
show up|B2|ortaya çıkmak, gelmek|to arrive or appear
shut down|B2|kapatmak, devre dışı bırakmak|to stop operating or close completely
sit down|A2|oturmak|to move into a seated position
slow down|B1|yavaşlamak|to reduce speed or activity
sort out|B2|halletmek, düzene sokmak|to organize or resolve a problem
speed up|B1|hızlanmak, hızlandırmak|to increase speed
stand by|B2|destek olmak; hazır beklemek|to support someone or wait ready for action
stand for|B2|temsil etmek, anlamına gelmek|to represent or symbolize
stand out|B2|öne çıkmak, göze çarpmak|to be noticeably better or different
stand up|A2|ayağa kalkmak|to rise to a standing position
stand up for|B2|savunmak, arkasında durmak|to defend a person or principle
stay away|B1|uzak durmak|to avoid going near someone or something
step up|C1|öne çıkmak, çabayı artırmak|to increase effort or take responsibility
stick to|B2|bağlı kalmak, şaşmamak|to continue following a plan or rule
switch off|B2|kapatmak; ilgisini kesmek|to turn off a device or stop paying attention
switch on|B1|cihazı açmak|to turn on a device or machine
take after|B2|aile bireyine benzemek|to resemble a parent or older relative
take back|B1|geri almak|to return something or withdraw a statement
take in|B2|özümsemek, anlamak; içeri almak|to absorb information or understand
take off|B1|havalanmak; çıkarmak; yükselmek|to leave the ground, remove, or become successful
take on|B2|üstlenmek; işe almak|to accept responsibility or employ
take out|A2|dışarı çıkarmak|to remove something from a place
take over|B2|devralmak|to take control of something
take up|B2|hobiye başlamak; yer kaplamak|to start a hobby or occupy time or space
think over|B2|iyice düşünmek|to consider carefully before deciding
think through|C1|enine boyuna düşünmek|to carefully consider all consequences
throw away|B1|atmak, çöpe atmak; boşa harcamak|to discard or waste an opportunity
try out|B1|denemek, test etmek|to test something to see if it works well
tune out|C1|ilgisini kesmek, duymazdan gelmek|to stop listening or paying attention
turn around|B1|yön değiştirmek; toparlanmak|to face the opposite way or improve a situation
turn down|B2|reddetmek; kısmak|to reject an offer or lower the volume
turn into|B1|dönüşmek, çevirmek|to transform or change into something else
turn off|B1|kapatmak; soğutmak|to switch off or make someone lose interest
turn on|B1|açmak; tetiklemek|to switch on or activate
turn out|B2|ortaya çıkmak, sonuçlanmak|to happen or end in a particular way
turn up|B2|çıkagelmek; sesini açmak|to appear unexpectedly or increase volume
wake up|A2|uyanmak, uyandırmak|to stop sleeping or cause someone to wake
wash up|A2|bulaşıkları yıkamak|to wash dishes after a meal
watch out|B1|dikkat etmek, tetikte olmak|to be careful of immediate danger
wear off|C1|etkisi geçmek, azalmak|to gradually disappear
weed out|C1|ayıklamak, elemek|to remove unwanted or unsuitable elements
wind up|C1|sonuçlanmak; sonlandırmak|to end up in a situation or conclude
wipe out|C1|yok etmek, silip süpürmek|to destroy completely or exhaust
work out|B1|çözüme kavuşmak; spor yapmak|to exercise or find a solution
wrap up|B2|toparlamak, sonlandırmak|to finish or complete something
write down|A2|not almak, yazmak|to record information in writing
zero in on|C1|hedefe yoğunlaşmak|to focus closely on a particular target
zone out|C1|dalgınlaşmak|to stop paying attention to one's surroundings
"""

# Sadece gerçek mecazi ve kalıplaşmış İngilizce deyimler (idioms)
IDIOM_SEED = """
a blessing in disguise|C1|ilk bakışta kötü görünen bir iyilik|something good that seemed bad at first
a dime a dozen|C1|çok sıradan, her yerde bulunan|very common and not particularly valuable
a double edged sword|C1|iki ucu keskin kılıç|something with both benefits and disadvantages
a drop in the ocean|C1|devede kulak|a very small amount compared with what is needed
a fish out of water|C1|sudan çıkmış balık gibi|someone feeling uncomfortable in an unfamiliar setting
a hot potato|C1|kimsenin dokunmak istemediği hassas konu|a controversial issue that is awkward to deal with
a leopard cannot change its spots|C2|can çıkar huy çıkmaz|people cannot change their fundamental nature
a long shot|C1|gerçekleşme ihtimali düşük girişim|an attempt with a small chance of success
a penny for your thoughts|C1|ne düşündüğünü söylesene|a way of asking someone what they are thinking about
a piece of cake|B1|çocuk oyuncağı, çok kolay|something very easy to do
a storm in a teacup|C2|bir kaşık suda fırtına|a lot of unnecessary anger or worry about a trivial matter
actions speak louder than words|B2|ayinesi iştir kişinin lafa bakılmaz|what you do matters more than what you say
add fuel to the fire|C1|yangına körükle gitmek|to make a bad situation even worse
against all odds|C1|tüm zorluklara rağmen|despite very unfavorable circumstances
ahead of the curve|C1|çağının ilerisinde|more advanced than others in a field
all ears|B2|can kulağıyla dinlemek|eager and fully attentive to listen
all in the same boat|B2|aynı gemide olmak|in the same difficult situation together
an arm and a leg|B2|ateş pahası|an extremely high price
at the drop of a hat|C1|anında, hiç tereddüt etmeden|immediately and without hesitation
at the end of the day|B2|günün sonunda, sonuç olarak|when everything is considered
back to square one|B2|en başa dönmek|back to the starting point after failure
back to the drawing board|C1|başa dönmek, sıfırdan planlamak|to start over because a plan failed
bad rap|C1|kötü şöhret, haksız eleştiri|an unfair negative reputation or criticism
ballpark figure|C1|kabaca tahmini rakam|a rough numerical estimate
bark up the wrong tree|C1|yanlış iz üzerinde olmak|to pursue a mistaken explanation or approach
barking up the wrong tree|C1|yanlış kişinin veya şeyin peşinde olmak|to pursue a mistaken explanation or approach
beat around the bush|C1|lafı dolandırmak|to avoid addressing the main subject directly
bend over backwards|C1|elinden gelenin fazlasını yapmak|to try extremely hard to help or please someone
best of both worlds|B2|iki dünyanın da en iyi yanları|an ideal situation combining two advantages
better late than never|B1|geç olsun güç olmasın|it is better to do something late than not at all
between a rock and a hard place|C1|iki arada bir derede kalmak|faced with two equally difficult choices
bite off more than you can chew|C1|boyundan büyük işe kalkışmak|to attempt more than one can manage
bite the bullet|C1|dişini sıkmak, zor olanı göze almak|to decide to do something difficult
bite your tongue|C1|dilini tutmak|to stop yourself from saying something
blow off steam|C1|stres atmak|to release strong feelings or tension
break a leg|B2|bol şans|good luck, especially before a performance
break even|B2|ne kâr ne zarar etmek|to have income equal to expenses
break the bank|B2|kesenin ağzını sonuna kadar açmak|to cost too much money
break the ice|B2|buzları eritmek, ortamı yumuşatmak|to make people feel more comfortable socially
break the news|B2|haberi vermek|to inform someone about important news
bring to light|C1|gün yüzüne çıkarmak|to reveal something previously hidden
burn bridges|C1|köprüleri yakmak|to permanently damage relationships or opportunities
burn the candle at both ends|C2|kendini aşırı yıpratmak|to work excessively hard from early morning to late night
burn the midnight oil|C1|gece geç saatlere kadar çalışmak|to work or study late into the night
bury the hatchet|C1|baltaları gömmek, barışmak|to end a conflict and make peace
by and large|C1|genel olarak, büyük ölçüde|on the whole; everything considered
by the book|C1|kurallarına uygun olarak|strictly according to established rules
by the skin of your teeth|C2|kıl payı|just barely, by a very narrow margin
call it a day|B2|bugünlük paydos etmek|to stop working for the rest of the day
call the shots|C1|kararları veren kişi olmak|to be in control of decisions
caught red handed|C1|suçüstü yakalanmak|caught in the act of doing something wrong
cold shoulder|C1|soğuk davranmak, yüz vermemek|deliberate unfriendly or dismissive behavior
cost an arm and a leg|B2|ateş pahası olmak|to be extremely expensive
couch potato|B2|televizyon karşısında tembellik eden kişi|a person who spends a lot of time sitting and watching TV
cross that bridge when you come to it|C1|sorun ortaya çıkınca düşünmek|to deal with a problem when it occurs
cry over spilled milk|C1|olmuş bitmiş bir şey için üzülmek|to regret something that cannot be changed
cut corners|C1|işten çalmak, ucuza kaçmak|to do something poorly to save time or money
cut to the chase|C1|sadede gelmek|to get directly to the main point
devil's advocate|C1|karşı görüşü savunan kişi|someone who argues an opposing view for discussion
don't judge a book by its cover|B2|dış görünüşe aldanma|do not judge something solely by its appearance
down to earth|B2|ayakları yere basan, mütevazı|practical, realistic, and unpretentious
draw the line|C1|sınır koymak|to establish a limit on acceptable behavior
drop the ball|C1|sorumluluğunu yerine getirememek|to fail to perform an expected responsibility
easier said than done|B2|söylemesi kolay, yapması zor|much more difficult to do than to talk about
elephant in the room|C1|herkesin bilip konuşmadığı büyük sorun|an obvious major problem that everyone avoids discussing
every cloud has a silver lining|B2|her şerde bir hayır vardır|every bad situation has a positive side
face the music|C1|sonuçlarına katlanmak|to accept the unpleasant consequences of actions
far cry from|C1|yanından bile geçmemek, çok farklı olmak|very different from something
feel under the weather|B2|kendini biraz hasta hissetmek|to feel slightly ill or unwell
fight or flight|B2|savaş ya da kaç tepkisi|instinctive stress response to danger
food for thought|C1|üzerinde düşünülecek konu|something that warrants serious consideration
for starters|B2|öncelikle, her şeyden önce|as the first point or reason
from scratch|B2|sıfırdan|from the very beginning, without using pre-made parts
get a taste of your own medicine|C1|kendi ilacının tadına bakmak|to experience the same bad treatment you gave others
get cold feet|C1|son anda korkup vazgeçmek|to suddenly feel nervous and hesitate
get out of hand|B2|kontrolden çıkmak|to become impossible to control
get over it|B1|atlatmak, takılmayı bırakmak|to accept an unpleasant reality and move on
get the ball rolling|C1|bir işi başlatmak|to start a process or activity
get wind of|C2|kulağına çalınmak, haber almak|to hear a rumor or secret information
give someone the benefit of the doubt|C1|aksine kanıt yokken iyi niyetli kabul etmek|to believe someone despite uncertainty
go against the grain|C2|alışılmışın tersine davranmak|to act contrary to usual expectations
go down in flames|C1|feci şekilde başarısız olmak|to fail spectacularly
go the extra mile|B2|fazladan çaba göstermek|to make a special extra effort
hang in there|B2|dayan, pes etme|to persist despite difficulties
have a lot on your plate|C1|çok fazla sorumluluğu olmak|to have many tasks or responsibilities
have bigger fish to fry|C1|daha önemli işleri olmak|to have more important matters to deal with
have mixed feelings|B2|karışık duygular içinde olmak|to feel both positive and negative about something
head over heels|C1|sırılsıklam âşık|deeply in love
hit the ground running|C1|işe hızlı ve etkili başlamak|to begin an activity with immediate energy
hit the nail on the head|C1|tam isabet ettirmek|to identify or describe something exactly
hit the road|B2|yola koyulmak|to begin a journey or leave
hit the sack|B2|yatıp uyumak|to go to bed
in a nutshell|B2|özetle, kısacası|in the fewest possible words
in hot water|B2|başı belada olmak|in a difficult situation or in trouble
in the blink of an eye|B2|göz açıp kapayıncaya kadar|extremely quickly
in the dark|B2|habersiz, bilgisiz|unaware of what is happening
in the heat of the moment|C1|o anki öfke veya heyecanla|while overwhelmed by strong emotion in the moment
in the long run|B2|uzun vadede|over a long period of time in the future
in the moment|B2|anı yaşayarak, o anda|fully focused on the present experience
in the nick of time|C1|tam zamanında, son anda|just before it is too late
in the same boat|B2|aynı durumda olmak|to share the same difficult situation
it takes two to tango|C1|tek elin sesi çıkmaz; sorumluluk iki taraflı|both parties involved share responsibility
jump on the bandwagon|C1|modaya veya çoğunluğa uymak|to join a popular trend or activity
jump the gun|C1|erken davranmak, acele etmek|to act too soon before the right time
keep a low profile|C1|göze batmamak|to avoid attracting attention
keep an eye on|B1|göz kulak olmak|to watch or look after carefully
keep your chin up|B2|moralini yüksek tutmak|to stay cheerful and hopeful in difficulty
keep your cool|B2|soğukkanlılığını korumak|to stay calm in a stressful situation
keep your fingers crossed|B2|şans dilemek|to hope for good luck
kill two birds with one stone|B2|bir taşla iki kuş vurmak|to achieve two goals with a single action
learn the ropes|C1|işin inceliklerini öğrenmek|to learn the basics of how a job or activity works
leave no stone unturned|C1|her yolu denemek|to examine every possible option
let the cat out of the bag|B2|ağzından baklayı çıkarmak, sırrı ifşa etmek|to accidentally reveal a secret
like a fish out of water|C1|sudan çıkmış balık gibi|feeling uncomfortable in an unfamiliar situation
lose your mind|B2|aklını kaçırmak, çıldırmak|to become overwhelmed, crazy, or very excited
make a long story short|B2|uzun lafın kısası|to summarize a story briefly
make a mountain out of a molehill|C1|pireyi deve yapmak|to exaggerate the importance of a small problem
make ends meet|C1|iki yakayı bir araya getirmek|to earn enough money to pay basic expenses
make up your mind|B1|karar vermek|to reach a firm decision
miss the boat|B2|fırsatı kaçırmak|to be too slow to take advantage of an opportunity
move the goalposts|C2|başarı koşullarını sonradan değiştirmek|to unfairly change the requirements for success
no pain no gain|B1|emek olmadan yemek olmaz|hard work is necessary to achieve something
not my cup of tea|B2|bana göre değil|not something that I enjoy or prefer
off the beaten track|C1|alışılmış rotanın dışında|away from commonly visited places
off the hook|C1|sorumluluktan veya beladan kurtulmuş|freed from blame, obligation, or trouble
on cloud nine|B2|havalara uçmak, çok mutlu olmak|extremely happy
on edge|B2|gergin, diken üstünde|nervous, tense, or anxious
on the ball|C1|dikkatli, işinin ehli|alert, competent, and quick to react
on the fence|C1|kararsız kalmak|unable to decide between two options
on the same page|B2|aynı fikirde, hemfikir|having the same understanding or agreement
on thin ice|C1|riskli bir durumda olmak|in danger of getting into trouble
once in a blue moon|B2|kırk yılda bir, çok nadir|happening very rarely
open a can of worms|C1|başına iş açmak|to create a complicated set of problems
out of the blue|B2|hiç beklenmedik bir anda|suddenly and unexpectedly
out of the woods|C1|tehlikeyi atlatmış olmak|past the most dangerous or difficult stage
piece of cake|B1|çocuk oyuncağı, çok kolay|something very easy to do
play devil's advocate|C1|tartışma için karşı görüşü savunmak|to argue the opposite side to test an idea
play it by ear|C1|duruma göre hareket etmek|to improvise instead of following a strict plan
play it safe|B2|garantiye almak, risk almamak|to avoid taking risks
pull someone's leg|B2|biriyle şakalaşmak, dalga geçmek|to tease or joke with someone playfully
pull the plug|C1|fişini çekmek, sonlandırmak|to stop or cancel a project or activity
pull yourself together|B2|kendini toparlamak|to calm down and behave normally
put all your eggs in one basket|C1|bütün umudunu tek seçeneğe bağlamak|to risk everything on a single plan
put your foot down|C1|kesin tavır almak|to insist firmly on a decision
rain on someone's parade|C1|birinin hevesini kursağında bırakmak|to spoil someone's plans or joy
read between the lines|B2|satır aralarını okumak|to understand an implied meaning
ring a bell|B2|tanıdık gelmek, bir şey çağrıştırmak|to sound familiar
rock the boat|C1|düzeni bozmak|to disturb a stable situation
rub salt in the wound|C1|yaraya tuz basmak|to make someone feel worse about a difficulty
rule of thumb|C1|genel kural, pratik ölçü|a practical principle based on experience
safe and sound|B2|sağ salim|completely safe and unharmed
second nature|C1|alışkanlık haline gelmiş|a habit or skill done effortlessly
see eye to eye|B2|aynı fikirde olmak|to agree with someone
silver lining|C1|umut ışığı, olumlu yön|a hopeful aspect in a bad situation
sit on the fence|C1|kararsız kalmak, taraf tutmamak|to avoid making a decision or taking a side
sit tight|B2|olduğun yerde sabırla beklemek|to remain patient and wait
skeleton in the closet|C2|gizlenen utanç verici sır|a hidden embarrassing secret from the past
so far so good|B1|şimdiye kadar her şey yolunda|things have gone well up to this point
speak of the devil|B2|iyi insan lafının üstüne gelir|said when the person being discussed appears
spill the beans|B2|ağzından baklayı çıkarmak|to reveal secret information
steal the show|C1|tüm ilgiyi toplamak|to attract the most attention and praise
sweep under the rug|C1|halının altına süpürmek, gizlemek|to conceal an unpleasant problem
take a rain check|C1|başka bir zamana ertelemek|to decline an invitation with the intention of accepting later
take it for granted|B2|çantada keklik görmek, kıymetini bilmemek|to assume something without appreciating it
take it with a grain of salt|C1|şüpheyle yaklaşmak, hemen inanmamak|to view something with skepticism
test the waters|C1|nabız yoklamak, ortamı denemek|to try something carefully before committing
the ball is in your court|C1|sıra sende|the responsibility for the next action is yours
the best of both worlds|B2|iki dünyanın da en iyisi|having the benefits of two different situations
the last straw|C1|bardağı taşıran son damla|the final problem that makes a situation unbearable
the tip of the iceberg|B2|buzdağının görünen kısmı|a small visible part of a much larger problem
think outside the box|B2|kalıpların dışında düşünmek|to think creatively and unconventionally
through thick and thin|C1|iyi günde kötü günde|through both good and difficult circumstances
throw in the towel|C1|havlu atmak, pes etmek|to stop trying and admit defeat
time flies|B1|zaman su gibi akıp gidiyor|time passes very quickly
turn a blind eye|C1|görmezden gelmek|to deliberately ignore something
twist someone's arm|C1|birini ikna etmek için baskı yapmak|to pressure someone into agreeing
under the weather|B2|keyifsiz, biraz hasta|feeling slightly ill or unwell
up in the air|B2|havada kalmış, belirsiz|still undecided or uncertain
up your sleeve|C1|gizli bir planı olmak|having a hidden plan or advantage
walk on eggshells|C1|çok dikkatli davranmak|to behave cautiously to avoid upsetting someone
water under the bridge|C1|geçmişte kalmış mesele|a past problem that no longer matters
when pigs fly|C1|asla olmayacak bir şey|something that is extremely unlikely to happen
wild goose chase|C1|boşuna uğraş|a futile search or pursuit
with flying colors|C1|büyük başarıyla|with excellent results
wrap your head around|C1|kavramak, aklının alması|to understand something complex or surprising
"""


SEPARABLE_CURATED = set("""
act out
add up
ask out
back up
blow up
break down
break up
bring about
bring back
bring down
bring in
bring up
brush off
build up
burn out
call back
call off
calm down
carry out
check out
clean up
clear up
cross out
cut back
cut down
cut off
drop off
eke out
ferret out
figure out
fill in
fill out
find out
flesh out
fob off
freak out
gear up
give away
give off
give up
hand in
hand over
hang up
hold back
hold up
iron out
keep up
lay off
lay out
leave out
let down
let go
line up
look up
make out
make up
mull over
open up
pass on
pass out
pay off
phase out
pick out
pick up
point out
pull off
pull over
put away
put down
put off
put on
put out
put together
rule out
set off
set out
set up
settle down
show off
shut down
slow down
sort out
speed up
step up
switch off
switch on
take back
take in
take off
take on
take out
take over
take up
think over
think through
throw away
try out
tune out
turn around
turn down
turn off
turn on
turn out
turn up
wake up
wash up
weed out
wind up
wipe out
work out
wrap up
write down
""".strip().splitlines())


VERB_LED_IDIOMS = set("""
add fuel to the fire
bark up the wrong tree
beat around the bush
bend over backwards
bite off more than you can chew
bite the bullet
bite your tongue
blow off steam
break a leg
break even
break the bank
break the ice
break the news
bring to light
burn bridges
burn the candle at both ends
burn the midnight oil
bury the hatchet
call it a day
call the shots
cost an arm and a leg
cross that bridge when you come to it
cry over spilled milk
cut corners
cut to the chase
draw the line
drop the ball
face the music
feel under the weather
get a taste of your own medicine
get cold feet
get out of hand
get over it
get the ball rolling
get wind of
give someone the benefit of the doubt
go against the grain
go down in flames
go the extra mile
hang in there
have a lot on your plate
have bigger fish to fry
have mixed feelings
hit the ground running
hit the nail on the head
hit the road
hit the sack
jump on the bandwagon
jump the gun
keep a low profile
keep an eye on
keep your chin up
keep your cool
keep your fingers crossed
kill two birds with one stone
learn the ropes
leave no stone unturned
let the cat out of the bag
lose your mind
make a long story short
make a mountain out of a molehill
make ends meet
make up your mind
miss the boat
move the goalposts
open a can of worms
play devil's advocate
play it by ear
play it safe
pull someone's leg
pull the plug
pull yourself together
put all your eggs in one basket
put your foot down
rain on someone's parade
read between the lines
ring a bell
rock the boat
rub salt in the wound
see eye to eye
sit on the fence
sit tight
speak of the devil
spill the beans
steal the show
sweep under the rug
take a rain check
take it for granted
take it with a grain of salt
test the waters
think outside the box
throw in the towel
turn a blind eye
twist someone's arm
walk on eggshells
wrap your head around
""".strip().splitlines())


def normalize_phrase(value):
    value = (value or "").lower()
    value = value.replace("_", " ")
    value = value.replace("-", " ")
    value = value.replace("’", "'")
    value = value.replace("‘", "'")

    return " ".join(value.strip().split())


def get_ipa(phrase):
    if ipa is None:
        return ""

    try:
        result = ipa.convert(phrase)

        if result and "*" not in result:
            result = result.strip("/ ")

            if result:
                return f"/{result}/"[:255]

    except Exception:
        pass

    return ""


def ensure_wordnet():
    try:
        wn.ensure_loaded()
        return

    except LookupError:
        pass

    try:
        nltk.download("wordnet", quiet=True)
        wn.ensure_loaded()

    except Exception as exc:
        raise CommandError(
            "WordNet yüklenemedi. NLTK WordNet "
            f"kurulumunu kontrol et: {exc}"
        ) from exc


def load_cefr_reference():
    levels = {}

    queryset = CEFRWord.objects.values_list(
        "word",
        "cefr_level"
    )

    for word, level in queryset.iterator(chunk_size=3000):
        key = normalize_phrase(word)
        level = (level or "").upper()

        if key and level in LEVEL_ORDER:
            levels[key] = level

    return levels


def estimate_cefr(phrase, frequency, cefr_reference):
    direct_level = cefr_reference.get(phrase)

    if direct_level:
        if direct_level == "A1":
            return "A2", True

        return direct_level, False

    component_ranks = [
        LEVEL_ORDER.get(cefr_reference.get(part, ""), 0)
        for part in phrase.split()
    ]

    hardest = max(component_ranks, default=0)

    if frequency >= 10:
        rank = 3
    elif frequency >= 2:
        rank = 4
    else:
        rank = 5

    rank = max(rank, hardest)
    rank = min(6, max(2, rank))

    for level, value in LEVEL_ORDER.items():
        if value == rank:
            return level, True

    return "B2", True


def classify_wordnet_phrase(phrase, parts, synset):
    if phrase in EXCLUDED_PHRASES:
        return None, False

    gloss = synset.definition() or ""
    is_verb = synset.pos() == wn.VERB

    if is_verb:
        if parts[0] not in EXCLUDED_VERB_HEADS:
            # 2 kelimelik gerçek parçacıklı phrasal verb (ör. shut down, line up, give up)
            if len(parts) == 2 and parts[1] in CORE_ADVERBIAL_PARTICLES:
                return "phrasal_verb", True

            # 3 kelimelik phrasal verb (ör. put up with, run out of, come up with)
            if (
                len(parts) == 3
                and parts[1] in CORE_ADVERBIAL_PARTICLES
                and parts[2] in PREPOSITION_ENDINGS
            ):
                return "phrasal_verb", True

        # Fiil öbeklerini körlemesine deyim sayma; yalnızca WordNet açıkça mecazi/deyim dediyse al
        if IDIOM_MARKERS.search(gloss) and parts[0] not in EXCLUDED_IDIOM_STARTERS:
            return "idiom", bool(wn.morphy(parts[0], wn.VERB))

        return None, False

    # Fiil dışı kayıtlarda sıradan zarf/edat öbeklerini (at least, for example, in front, and then) alma.
    # Yalnızca tanımında açıkça mecazi/deyimsel işareti olanları deyim say.
    if (
        IDIOM_MARKERS.search(gloss)
        and parts[0] not in EXCLUDED_IDIOM_STARTERS
    ):
        return "idiom", False

    return None, False


def wordnet_separability(parts, lemma, synset):
    if (
        len(parts) != 2
        or parts[1] not in SEPARABLE_PARTICLES
    ):
        return "no"

    try:
        frames = (
            set(lemma.frame_ids())
            | set(synset.frame_ids())
        )
    except Exception:
        frames = set()

    if frames and not frames.intersection(TRANSITIVE_FRAMES):
        return "no"

    return "unknown"


def make_record(
    phrase,
    category,
    level,
    translation,
    definition,
    source,
    level_is_estimated,
    is_verb_led,
    separability="no",
    example="",
    phonetic="",
):
    parts = phrase.split()

    return {
        "phrase": phrase,
        "category": category,
        "cefr_level": level,
        "turkish_translation": translation[:255],
        "english_definition": definition,
        "phonetic": phonetic[:255],
        "example_sentence": example,
        "first_word": parts[0],
        "word_count": len(parts),
        "is_verb_led": is_verb_led,
        "separability": separability,
        "source": source,
        "level_is_estimated": level_is_estimated,
    }


def read_curated_entries(cefr_reference):
    records = {}

    for category, seed_text in (
        ("phrasal_verb", PHRASAL_SEED),
        ("idiom", IDIOM_SEED),
    ):
        for line in seed_text.strip().splitlines():
            line = line.strip()

            if not line:
                continue

            phrase, level, translation, definition = (
                part.strip()
                for part in line.split("|", 3)
            )

            phrase = normalize_phrase(phrase)
            if not phrase or phrase in EXCLUDED_PHRASES:
                continue

            is_estimated = True
            exact_level = cefr_reference.get(phrase)

            if exact_level in LEVEL_ORDER:
                level = exact_level

                if level == "A1":
                    level = "A2"
                else:
                    is_estimated = False

            is_verb_led = (
                category == "phrasal_verb"
                or phrase in VERB_LED_IDIOMS
            )

            separability = (
                "yes"
                if category == "phrasal_verb"
                and phrase in SEPARABLE_CURATED
                else "no"
            )

            records[phrase] = make_record(
                phrase=phrase,
                category=category,
                level=level,
                translation=translation,
                definition=definition,
                source="curated",
                level_is_estimated=is_estimated,
                is_verb_led=is_verb_led,
                separability=separability,
            )

    return records


def collect_wordnet_entries(cefr_reference):
    collected = {}

    for synset in wn.all_synsets():
        for lemma in synset.lemmas():
            raw_name = lemma.name()

            if "_" not in raw_name and " " not in raw_name:
                continue

            phrase = normalize_phrase(raw_name)

            if not phrase or len(phrase) > 255:
                continue

            if not VALID_PHRASE.fullmatch(phrase):
                continue

            parts = phrase.split()

            if len(parts) < 2 or len(parts[0]) > 100:
                continue

            category, is_verb_led = classify_wordnet_phrase(
                phrase,
                parts,
                synset,
            )

            if not category:
                continue

            frequency = lemma.count()
            definition = synset.definition() or ""
            examples = synset.examples()
            example = examples[0] if examples else ""

            if not definition:
                continue

            level, estimated = estimate_cefr(
                phrase,
                frequency,
                cefr_reference
            )

            separability = "no"

            if category == "phrasal_verb":
                separability = wordnet_separability(
                    parts,
                    lemma,
                    synset
                )

            candidate = make_record(
                phrase=phrase,
                category=category,
                level=level,
                translation="",
                definition=definition,
                source="wordnet",
                level_is_estimated=estimated,
                is_verb_led=is_verb_led,
                separability=separability,
                example=example,
            )

            score = (
                1 if category == "phrasal_verb" else 0,
                frequency,
                1 if example else 0,
            )

            previous = collected.get(phrase)

            if previous is None or score > previous[0]:
                collected[phrase] = (score, candidate)

    return {
        phrase: item[1]
        for phrase, item in collected.items()
    }


class Command(BaseCommand):
    help = (
        "WordNet (sıkı filtreli) ve Lexify küratörlü listelerinden "
        "temiz phrasal verb ve idiom kütüphanesini oluşturur."
    )

    def handle(self, *args, **options):
        self.stdout.write(
            self.style.NOTICE("Lexify Phrase Loader (Temiz Filtre) başlatıldı.")
        )

        ensure_wordnet()

        self.stdout.write("Mevcut CEFR referansları okunuyor...")
        cefr_reference = load_cefr_reference()

        self.stdout.write("WordNet çok kelimeli ifadeleri sıkı filtreyle taranıyor...")
        wordnet_entries = collect_wordnet_entries(cefr_reference)
        self.stdout.write(f"Temiz WordNet adayları: {len(wordnet_entries)}")

        curated_entries = read_curated_entries(cefr_reference)
        self.stdout.write(f"Lexify küratörlü ifadeleri: {len(curated_entries)}")

        records = dict(wordnet_entries)
        for phrase, record in curated_entries.items():
            old_record = records.get(phrase)
            if old_record and not record["example_sentence"]:
                record["example_sentence"] = old_record["example_sentence"]
            records[phrase] = record

        existing = {
            entry.phrase: entry
            for entry in PhraseEntry.objects.all().iterator(chunk_size=2000)
        }

        # Önceki gevşek filtreden kalan hatalı kayıtları (at least, for example, think of vb.) temizle
        stale_ids = [
            entry.id
            for phrase, entry in existing.items()
            if entry.source in ("wordnet", "curated") and phrase not in records
        ]

        new_entries = []
        update_entries = []
        now = timezone.now()

        update_fields = [
            "category",
            "cefr_level",
            "turkish_translation",
            "english_definition",
            "phonetic",
            "example_sentence",
            "first_word",
            "word_count",
            "is_verb_led",
            "separability",
            "source",
            "level_is_estimated",
            "updated_at",
        ]

        self.stdout.write("IPA ve veritabanı güncellemeleri hazırlanıyor...")

        for phrase, record in sorted(records.items()):
            old = existing.get(phrase)

            if old is None:
                record["phonetic"] = record["phonetic"] or get_ipa(phrase)
                new_entries.append(PhraseEntry(**record))
                continue

            if old.source == "external":
                continue

            if old.source == "curated" and record["source"] == "wordnet":
                continue

            changed = False
            metadata_fields = [
                "category",
                "cefr_level",
                "first_word",
                "word_count",
                "is_verb_led",
                "separability",
                "source",
                "level_is_estimated",
            ]

            for field in metadata_fields:
                new_value = record[field]
                if (
                    field in ("cefr_level", "level_is_estimated")
                    and not old.level_is_estimated
                    and record["level_is_estimated"]
                ):
                    continue
                if getattr(old, field) != new_value:
                    setattr(old, field, new_value)
                    changed = True

            definition = record["english_definition"]
            if definition and (not old.english_definition or record["source"] == "curated"):
                if old.english_definition != definition:
                    old.english_definition = definition
                    changed = True

            translation = record["turkish_translation"]
            if translation and (not old.turkish_translation or record["source"] == "curated"):
                if old.turkish_translation != translation:
                    old.turkish_translation = translation
                    changed = True

            if not old.phonetic:
                phonetic = get_ipa(phrase)
                if phonetic:
                    old.phonetic = phonetic
                    changed = True

            if not old.example_sentence and record["example_sentence"]:
                old.example_sentence = record["example_sentence"]
                changed = True

            if changed:
                old.updated_at = now
                update_entries.append(old)

        deleted_count = 0
        cleared_cache_count = 0

        with transaction.atomic():
            if stale_ids:
                deleted_count, _ = PhraseEntry.objects.filter(id__in=stale_ids).delete()

            if new_entries:
                PhraseEntry.objects.bulk_create(
                    new_entries,
                    batch_size=500,
                    ignore_conflicts=True,
                )

            if update_entries:
                PhraseEntry.objects.bulk_update(
                    update_entries,
                    update_fields,
                    batch_size=200,
                )

            # Eski hatalı deyimlerin analiz önbelleğinden tekrar gelmemesi için önbelleği yenile
            cleared_cache_count, _ = GlobalAnalyzedText.objects.all().delete()

        category_counts = Counter(
            PhraseEntry.objects.values_list("category", flat=True)
        )
        total = PhraseEntry.objects.count()
        translated_count = PhraseEntry.objects.exclude(turkish_translation="").count()

        self.stdout.write("")
        self.stdout.write(self.style.SUCCESS("Lexify Phrase Loader temizleme ve yükleme tamamlandı."))
        self.stdout.write(f"Silinen hatalı/eski kayıt: {deleted_count}")
        self.stdout.write(f"Yeni eklenen kayıt: {len(new_entries)}")
        self.stdout.write(f"Güncellenen kayıt: {len(update_entries)}")
        self.stdout.write(f"Temizlenen analiz önbelleği: {cleared_cache_count}")
        self.stdout.write(f"Toplam phrasal verb: {category_counts.get('phrasal_verb', 0)}")
        self.stdout.write(f"Toplam gerçek idiom: {category_counts.get('idiom', 0)}")
        self.stdout.write(f"Türkçe anlamı hazır: {translated_count}")
        self.stdout.write(self.style.SUCCESS(f"Toplam temiz veritabanı kaydı: {total}"))