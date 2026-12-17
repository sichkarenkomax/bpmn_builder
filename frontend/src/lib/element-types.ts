import { t } from './i18n'; // Человекочитаемые названия типов BPMN для инспектора.
// Технический `$type` остаётся рядом подсказкой — по нему удобно искать в XML.

const ELEMENT_TYPE_LABELS: Record<string, string> = {
  'bpmn:Task': t('Задача'),
  'bpmn:UserTask': t('Пользовательская задача'),
  'bpmn:ServiceTask': t('Сервисная задача'),
  'bpmn:ScriptTask': t('Скрипт-задача'),
  'bpmn:ManualTask': t('Ручная задача'),
  'bpmn:BusinessRuleTask': t('Задача бизнес-правила'),
  'bpmn:SendTask': t('Отправка сообщения'),
  'bpmn:ReceiveTask': t('Получение сообщения'),
  'bpmn:CallActivity': t('Вызов процесса'),
  'bpmn:SubProcess': t('Подпроцесс'),
  'bpmn:AdHocSubProcess': t('Ad-hoc подпроцесс'),
  'bpmn:Transaction': t('Транзакция'),
  'bpmn:StartEvent': t('Стартовое событие'),
  'bpmn:EndEvent': t('Завершающее событие'),
  'bpmn:IntermediateCatchEvent': t('Промежуточное событие (ожидание)'),
  'bpmn:IntermediateThrowEvent': t('Промежуточное событие (отправка)'),
  'bpmn:BoundaryEvent': t('Граничное событие'),
  'bpmn:ExclusiveGateway': t('Эксклюзивный шлюз'),
  'bpmn:InclusiveGateway': t('Инклюзивный шлюз'),
  'bpmn:ParallelGateway': t('Параллельный шлюз'),
  'bpmn:ComplexGateway': t('Комплексный шлюз'),
  'bpmn:EventBasedGateway': t('Шлюз по событию'),
  'bpmn:SequenceFlow': t('Поток управления'),
  'bpmn:MessageFlow': t('Поток сообщений'),
  'bpmn:Association': t('Ассоциация'),
  'bpmn:DataInputAssociation': t('Связь входных данных'),
  'bpmn:DataOutputAssociation': t('Связь выходных данных'),
  'bpmn:DataObjectReference': t('Объект данных'),
  'bpmn:DataStoreReference': t('Хранилище данных'),
  'bpmn:TextAnnotation': t('Текстовая аннотация'),
  'bpmn:Group': t('Группа'),
  'bpmn:Participant': t('Пул'),
  'bpmn:Lane': t('Дорожка'),
  'bpmn:Collaboration': t('Коллаборация'),
  'bpmn:Process': t('Процесс'),
  label: t('Подпись'),
};

export function elementTypeLabel(type: string): string {
  const exact = ELEMENT_TYPE_LABELS[type];
  if (exact) {
    return exact;
  }
  // События с определениями приходят как bpmn:StartEvent с eventDefinitions;
  // для неизвестного типа оставляем техническое имя без префикса.
  return type.replace(/^bpmn:/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
}
