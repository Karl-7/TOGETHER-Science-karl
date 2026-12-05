// Text for the firmware installer (EN + SV).
import { defineDictionary } from '../i18n';

export const firmwareMessages = defineDictionary(
  {
    'fw.open': 'Install board firmware',
    'fw.title': 'Install the board firmware',
    'fw.about': 'Puts the Lab Base program on an Atech board, once. After that the experiments drive the board over USB and never need it again.',
    'fw.steps': 'Plug the board in with a data cable, press Install and pick the board in the list. It takes about a minute; keep the cable in.',
    'fw.version': 'Lab Base for the {chip}, {kb} KB, built with {sdk}.',
    'fw.board': 'Which board? Count its ports.',
    'fw.ports': '{n}-port board',
    'fw.install': 'Install',
    'fw.again': 'Install again',
    'fw.connect': 'Talking to the board…',
    'fw.write': 'Writing {pct}%',
    'fw.restart': 'Restarting the board…',
    'fw.done': 'Done. The board runs Lab Base now: connect it to an experiment.',
    'fw.unsupported': 'Installing needs Chrome or Edge on a computer.',
  },
  {
    'fw.open': 'Installera kortets programvara',
    'fw.title': 'Installera kortets programvara',
    'fw.about': 'Lägger Lab Base-programmet på ett Atech-kort, en gång. Sedan styr experimenten kortet över USB och behöver det aldrig igen.',
    'fw.steps': 'Anslut kortet med en datakabel, tryck Installera och välj kortet i listan. Det tar ungefär en minut; låt kabeln sitta.',
    'fw.version': 'Lab Base för {chip}, {kb} KB, byggd med {sdk}.',
    'fw.board': 'Vilket kort? Räkna portarna.',
    'fw.ports': 'Kort med {n} portar',
    'fw.install': 'Installera',
    'fw.again': 'Installera igen',
    'fw.connect': 'Pratar med kortet…',
    'fw.write': 'Skriver {pct} %',
    'fw.restart': 'Startar om kortet…',
    'fw.done': 'Klart. Kortet kör Lab Base nu: anslut det till ett experiment.',
    'fw.unsupported': 'Installationen behöver Chrome eller Edge på en dator.',
  },
);
