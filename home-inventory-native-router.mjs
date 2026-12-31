/** Automations owner router. The authenticated native host supplies core bindings. */
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {meshAutomationInventory} from './inventory.mjs';
import {createHomeInventoryRouter} from './home-inventory.mjs';

const root=process.env.TR_PACKAGE_ROOT;
if(!root||!path.isAbsolute(root))throw Error('Native Present host required');
const {Router}=createRequire(path.join(root,'package.json'))('express');
const {requireAuthenticated}=await import(pathToFileURL(path.join(root,'src/server/auth.mjs')).href);
export default createHomeInventoryRouter({Router,requireAuth:requireAuthenticated,
  readInventory:()=>meshAutomationInventory(root,{localOnly:true})});
