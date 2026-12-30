import { listPlaceholder } from '../../projects/ngx-virtual-dnd/src/lib/utils/list-draggables';
import { ListHostComponent } from './frame-render';
import { FadingRowsHostComponent, sticky, nextLayout } from './sticky';
import '@angular/compiler';
import {
  effect,
  signal,
  afterRenderEffect,
  afterEveryRender,
  afterNextRender,
  Injector,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { bootstrapApplication } from '@angular/platform-browser';
import { expect } from 'chai';
import { DragStateService } from '../../projects/ngx-virtual-dnd/src/lib/services/drag-state.service';
import { insertAt } from '../../projects/ngx-virtual-dnd/src/lib/utils/drop-helpers';
import { createRows } from './rows';
import { scroll } from './scroll';

TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting(), {
  errorOnUnknownElements: true,
  errorOnUnknownProperties: true,
});
const vdnd = {
  listPlaceholder,
  ListHostComponent,
  FadingRowsHostComponent,
  sticky,
  nextLayout,
  expect,
  effect,
  signal,
  afterRenderEffect,
  afterEveryRender,
  afterNextRender,
  Injector,
  TestBed,
  bootstrapApplication,
  DragStateService,
  insertAt,
  OWN_SCROLL_LIST: 'a scroll container of the app',
  scroll,
  get rows() {
    return createRows();
  },
};
declare global {
  interface Window {
    vdnd: typeof vdnd;
  }
}
window.vdnd = vdnd;
