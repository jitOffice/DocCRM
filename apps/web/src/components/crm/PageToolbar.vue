<template>
  <div class="crm-toolbar" role="region" aria-label="列表筛选与操作">
    <div class="crm-toolbar__filters"><slot /></div>
    <div class="crm-toolbar__actions"><slot name="actions" /></div>
  </div>
</template>
